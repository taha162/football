"use server";

import { getLocale } from "next-intl/server";
import { revalidatePath } from "next/cache";
import { redirect } from "@/i18n/navigation";
import { isLocale, type Locale } from "@/i18n/routing";
import { fail, ok, type ActionState } from "@/lib/actions";
import { safeNext } from "@/lib/auth";
import { afterSecondStep } from "@/lib/second-factor";
import { createClient } from "@/lib/supabase/server";
import { confirmSecondFactor, startSecondFactor, turnOffSecondFactor, verifySecondFactor, type Outcome } from "@/server/mfa-core";

/**
 * Two-step verification with an authenticator app (TOTP, Supabase Auth MFA):
 * the site's forms, over the shared steps in server/mfa-core.ts (the phone app
 * uses the same through /api/app/second-factor). The database enforces it
 * (migration 0027): once the app is confirmed, a session that only passed the
 * password can neither read nor change anything as that person.
 */

async function currentLocale(): Promise<Locale> {
  const l = await getLocale();
  return isLocale(l) ? l : "ar";
}

const asState = <T,>(o: Outcome<T>, success?: string): ActionState<T> => (o.ok ? ok(success ?? o.message, o.data) : fail(o.code, o.fields));

/** Step 1 of turning it on: a new secret, shown as a QR code and as text. */
export async function startSecondFactorAction(): Promise<ActionState<{ factorId: string; qr: string; secret: string }>> {
  const result = await startSecondFactor(await createClient());
  if (!result.ok) return fail(result.code);
  const { factorId, qr, secret } = result.data!;
  return ok(undefined, { factorId, qr, secret });
}

/** Step 2 of turning it on: the first code from the app confirms it (and this session passes the second step). */
export async function confirmSecondFactorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const result = await confirmSecondFactor(await createClient(), fd.get("factor_id"), fd.get("code"));
  if (result.ok) revalidatePath("/[locale]/settings", "page");
  return asState(result);
}

/** After the password: the code from the app completes sign-in. */
export async function verifySecondFactorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const result = await verifySecondFactor(await createClient(), fd.get("code"));
  if (!result.ok) return asState(result);
  redirect({ href: afterSecondStep(safeNext(fd.get("next"))), locale: await currentLocale() });
  return ok();
}

/** Turning it off takes a current code too, so a session left open somewhere can't do it alone. */
export async function turnOffSecondFactorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const result = await turnOffSecondFactor(await createClient(), fd.get("code"));
  if (result.ok) revalidatePath("/[locale]/settings", "page");
  return asState(result);
}
