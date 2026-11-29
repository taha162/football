import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { authErrorCode, emailDeliveryError } from "@/lib/auth-errors";
import { logger } from "@/lib/log";
import { isPhoneAccountEmail, normalizePhone } from "@/lib/phone";
import { startVerification } from "@/lib/phone-verification";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import { accountTag, allowed, buckets, count, countFailure } from "@/lib/throttle";
import { whatsappConfig } from "@/lib/whatsapp";
import { checkAccountPassword } from "@/server/account-deletion";

/**
 * Adding or changing the account's e-mail or phone number, shared by the site
 * (server/account.ts) and the phone app (/api/app/account). Both ask for the
 * password first: a session left open somewhere is not enough to move the
 * account to someone else's address. Then the new address proves itself: a
 * code e-mailed to it, or a code sent from the number's WhatsApp (as at
 * sign-up). The member is notified either way (migration 0047).
 *
 * `supabase` holds the member's session; `user` is who it belongs to, as the
 * server read it (never as a client said).
 */

type Db = SupabaseClient<Database>;
type Member = { id: string; email: string };
type Failure = { ok: false; code: string; fields?: Record<string, string> };
export type ChangeOutcome<T = object> = ({ ok: true } & T) | Failure;
/** Which address's code an e-mail change still waits for, when Supabase asks for both (its «Secure email change»). */
export type EmailStep = "new" | "current";

const emailField = z.string().trim().toLowerCase().email("invalid_email").max(254);

async function passwordOk(email: string, password: unknown): Promise<Failure | null> {
  const result = await checkAccountPassword(email, String(password ?? ""));
  if (result.ok) return null;
  return result.field ? { ok: false, code: "validation", fields: { [result.field.name]: result.field.error } } : { ok: false, code: result.code };
}

/** Phone: the number typed and the password; then the code from that number's WhatsApp (a verification ticket). */
export async function startPhoneChange(user: Member, phoneRaw: unknown, password: unknown): Promise<ChangeOutcome<{ ticket: string }>> {
  if (!whatsappConfig().enabled) return { ok: false, code: "whatsapp_unavailable" };
  const phone = normalizePhone(String(phoneRaw ?? ""));
  if (!phone) return { ok: false, code: "validation", fields: { phone: "invalid_phone" } };
  const wrong = await passwordOk(user.email, password);
  if (wrong) return wrong;
  const started = await startVerification("phone_change", user.id, phone);
  if ("error" in started) return started.error === "same_phone" ? { ok: false, code: "validation", fields: { phone: "same_phone" } } : { ok: false, code: started.error };
  return { ok: true, ticket: started.ticket };
}

/** E-mail, step one: Supabase e-mails a code to the new address (and to the old one, if it asks for both). */
export async function startEmailChange(supabase: Db, user: Member, emailRaw: unknown, password: unknown): Promise<ChangeOutcome> {
  const parsed = emailField.safeParse(emailRaw);
  if (!parsed.success) return { ok: false, code: "validation", fields: { email: "invalid_email" } };
  if (parsed.data === user.email.toLowerCase()) return { ok: false, code: "validation", fields: { email: "same_email" } };
  const wrong = await passwordOk(user.email, password);
  if (wrong) return wrong;
  // Codes e-mailed: limited per account, so nobody's inbox can be flooded.
  if (!(await count(await buckets([], [["resendAccount", user.id]])))) return { ok: false, code: "too_many_attempts" };
  const { error } = await supabase.auth.updateUser({ email: parsed.data });
  if (error) {
    const code = authErrorCode(error);
    if (emailDeliveryError(error)) logger.error("email_change_send_failed", { status: error.status, code: error.code });
    return { ok: false, code: code === "invalid_credentials" ? "auth_failed" : code };
  }
  return { ok: true };
}

/** E-mail: the code again (a new one, to the same new address). */
export async function resendEmailChange(supabase: Db, user: Member): Promise<ChangeOutcome> {
  const { data } = await supabase.auth.getUser();
  const pending = data.user?.new_email;
  if (!pending) return { ok: false, code: "no_email_change" };
  if (!(await count(await buckets([], [["resendAccount", user.id]])))) return { ok: false, code: "too_many_attempts" };
  const { error } = await supabase.auth.updateUser({ email: pending });
  if (error) return { ok: false, code: authErrorCode(error) };
  return { ok: true };
}

/**
 * E-mail, step two: the code. Supabase changes the address once the new one
 * is confirmed, or, when it asks for both, once the old one is too: then the
 * answer says which address's code is still needed. An account made with
 * WhatsApp has only an internal address that receives nothing, so the new
 * address's code is enough.
 */
export async function confirmEmailChange(supabase: Db, user: Member, codeRaw: unknown, left: EmailStep): Promise<ChangeOutcome<{ done: true; email: string } | { done: false; left: EmailStep }>> {
  const token = String(codeRaw ?? "").replace(/\s/g, "");
  if (!/^[0-9]{6,10}$/.test(token)) return { ok: false, code: "validation", fields: { code: "invalid_code" } };
  const { data: auth } = await supabase.auth.getUser();
  const current = auth.user?.email ?? "";
  const pending = auth.user?.new_email;
  if (!pending) return { ok: false, code: "no_email_change" };
  // Guessing codes: limited per account and per device.
  const limits = await buckets(["signinDevice"], [["codeAccount", user.id]]);
  if (!(await allowed(limits, current))) return { ok: false, code: "too_many_attempts" };
  // The code typed is for the address still waiting; the other one is tried too (either order works).
  const tries = left === "current" ? [current, pending] : isPhoneAccountEmail(current) ? [pending] : [pending, current];
  let verified: { email?: string | null } | null = null;
  let usedFor: string | null = null;
  for (const address of tries) {
    const { data, error } = await supabase.auth.verifyOtp({ email: address, token, type: "email_change" });
    if (!error) {
      verified = data.user ?? {};
      usedFor = address;
      break;
    }
    if (error.status === 429) return { ok: false, code: "rate_limited" };
  }
  if (!verified) {
    logger.warn("email_change_code_failed", { account: accountTag(user.id) });
    await countFailure(limits, current);
    return { ok: false, code: "invalid_code" };
  }
  let done = verified.email?.toLowerCase() === pending.toLowerCase();
  if (!done && isPhoneAccountEmail(current)) {
    // Supabase also wants the internal address's code, which nobody can receive: the new address
    // is proven by its own code, so the change is finished here.
    const admin = createAdminClient();
    const { data: fresh } = admin ? await admin.auth.admin.getUserById(user.id) : { data: null };
    if (admin && fresh?.user?.new_email?.toLowerCase() === pending.toLowerCase()) {
      const { error } = await admin.auth.admin.updateUserById(user.id, { email: pending, email_confirm: true });
      if (error) {
        logger.error("email_change_finish_failed", { status: error.status });
        return { ok: false, code: authErrorCode(error) };
      }
      done = true;
    }
  }
  // Supabase waits for the other address's code too.
  if (!done) return { ok: true, done: false, left: usedFor === pending ? "current" : "new" };
  const { error: noteError } = (await createAdminClient()?.rpc("account_email_changed", { p_user_id: user.id, p_email: pending })) ?? { error: null };
  if (noteError) logger.warn("email_change_note_failed", { code: noteError.code });
  return { ok: true, done: true, email: pending };
}
