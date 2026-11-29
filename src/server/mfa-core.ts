import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { logger } from "@/lib/log";
import { allowed, buckets, countFailure } from "@/lib/throttle";

/**
 * Two-step verification with an authenticator app (TOTP, Supabase Auth MFA),
 * shared by the site's actions (server/mfa.ts) and the phone app
 * (/api/app/second-factor): the same steps and the same limits on wrong codes,
 * whichever asks. `supabase` holds the member's session.
 */

/** Shown in the authenticator app next to the account. */
const ISSUER = "Al-Malab";

export const sixDigits = z
  .string()
  .transform((v) => v.replace(/\s/g, ""))
  .pipe(z.string().regex(/^\d{6}$/, "app_code"));

export type Outcome<T = undefined> = { ok: true; data?: T; message?: string } | { ok: false; code: string; fields?: Record<string, string> };
const failure = (code: string, fields?: Record<string, string>): Outcome<never> => ({ ok: false, code, fields });

/** The confirmed authenticator app of the signed-in person, if any. */
async function verifiedFactor(supabase: SupabaseClient): Promise<string | null> {
  const { data } = await supabase.auth.mfa.listFactors();
  return data?.totp.find((f) => f.status === "verified")?.id ?? null;
}

/**
 * Checks a code from the app against the given factor; wrong codes count
 * towards the same limits as e-mailed codes (per account, and per device).
 */
async function checkCode(supabase: SupabaseClient, user: { id: string; email?: string }, factorId: string, code: string): Promise<Outcome<never> | null> {
  const limits = await buckets(["signinDevice"], [["codeAccount", `second-factor:${user.id}`]]);
  const account = user.email || undefined;
  if (!(await allowed(limits, account))) return failure("too_many_attempts");
  const { error } = await supabase.auth.mfa.challengeAndVerify({ factorId, code });
  if (!error) return null;
  if (error.status === 429) return failure("rate_limited");
  logger.warn("second_factor_code_failed", { user: user.id });
  await countFailure(limits, account);
  return failure("invalid_code");
}

/** Step 1 of turning it on: a new secret, as a QR code (SVG, base64) and as text. */
export async function startSecondFactor(supabase: SupabaseClient): Promise<Outcome<{ factorId: string; qr: string; secret: string; uri: string }>> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return failure("not_authenticated");
  const { data: factors } = await supabase.auth.mfa.listFactors();
  if (factors?.totp.some((f) => f.status === "verified")) return failure("second_factor_on");
  // An earlier set-up that was never confirmed: replaced by this one.
  for (const f of factors?.all ?? []) {
    if (f.factor_type === "totp" && f.status === "unverified") await supabase.auth.mfa.unenroll({ factorId: f.id });
  }
  const { data, error } = await supabase.auth.mfa.enroll({ factorType: "totp", issuer: ISSUER });
  if (error || !data) {
    logger.error("second_factor_enroll_failed", { status: error?.status, code: error?.code });
    return failure("generic");
  }
  // Supabase sends the picture as raw SVG text; base64 keeps characters like "#" from cutting the address short.
  const svg = data.totp.qr_code.replace(/^data:image\/svg\+xml;[^,]*,/, "");
  const qr = `data:image/svg+xml;base64,${Buffer.from(svg, "utf8").toString("base64")}`;
  return { ok: true, data: { factorId: data.id, qr, secret: data.totp.secret, uri: data.totp.uri } };
}

/** Step 2 of turning it on: the first code from the app confirms it (and this session passes the second step). */
export async function confirmSecondFactor(supabase: SupabaseClient, factorIdRaw: unknown, codeRaw: unknown): Promise<Outcome> {
  const factorId = z.string().uuid().safeParse(factorIdRaw);
  const code = sixDigits.safeParse(codeRaw ?? "");
  if (!factorId.success) return failure("invalid");
  if (!code.success) return failure("validation", { code: "app_code" });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return failure("not_authenticated");
  const refused = await checkCode(supabase, auth.user, factorId.data, code.data);
  if (refused) return refused;
  logger.info("second_factor_enabled", { user: auth.user.id });
  return { ok: true, message: "second_factor_on" };
}

/** After the password: the code from the app completes sign-in. */
export async function verifySecondFactor(supabase: SupabaseClient, codeRaw: unknown): Promise<Outcome> {
  const code = sixDigits.safeParse(codeRaw ?? "");
  if (!code.success) return failure("validation", { code: "app_code" });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return failure("not_authenticated");
  const factorId = await verifiedFactor(supabase);
  if (!factorId) return failure("second_factor_off");
  const refused = await checkCode(supabase, auth.user, factorId, code.data);
  return refused ?? { ok: true };
}

/** Turning it off takes a current code too, so a session left open somewhere can't do it alone. */
export async function turnOffSecondFactor(supabase: SupabaseClient, codeRaw: unknown): Promise<Outcome> {
  const code = sixDigits.safeParse(codeRaw ?? "");
  if (!code.success) return failure("validation", { code: "app_code" });
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return failure("not_authenticated");
  const factorId = await verifiedFactor(supabase);
  if (!factorId) return failure("second_factor_off");
  const refused = await checkCode(supabase, auth.user, factorId, code.data);
  if (refused) return refused;
  const { error } = await supabase.auth.mfa.unenroll({ factorId });
  if (error) {
    logger.error("second_factor_unenroll_failed", { status: error.status, code: error.code });
    return failure(error.code === "insufficient_aal" ? "mfa_required" : "generic");
  }
  logger.info("second_factor_disabled", { user: auth.user.id });
  return { ok: true, message: "second_factor_off" };
}
