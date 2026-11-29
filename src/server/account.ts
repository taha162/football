"use server";

import { revalidatePath } from "next/cache";
import { cookies } from "next/headers";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { isLocale } from "@/i18n/routing";
import { fail, ok, type ActionState } from "@/lib/actions";
import { getCurrentUser } from "@/lib/auth";
import { setVerifyTicket } from "@/lib/phone-verification";
import { createClient } from "@/lib/supabase/server";
import { deleteOwnAccount } from "@/server/account-deletion";
import { confirmEmailChange, resendEmailChange, startEmailChange, startPhoneChange } from "@/server/account-change";

/**
 * Adding or changing the account's e-mail or phone number (settings), with
 * the checks in server/account-change.ts (shared with the phone app).
 */

/** Which code an e-mail change still waits for, when Supabase asks for both (its «Secure email change»). */
const STEP_COOKIE = "malaab_email_change_left";

async function goTo(href: string) {
  const l = await getLocale();
  redirect({ href, locale: isLocale(l) ? l : "ar" });
}

/** Phone: the number typed, then the code from that number's WhatsApp (the waiting page). */
export async function startPhoneChangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user?.email) return fail("not_authenticated");
  const res = await startPhoneChange({ id: user.id, email: user.email }, fd.get("phone"), fd.get("current_password"));
  if (!res.ok) return fail(res.code, res.fields);
  await setVerifyTicket(res.ticket);
  await goTo("/verify-whatsapp");
  return ok();
}

/** E-mail, step one: Supabase e-mails a code to the new address (and to the old one, if it asks for both). */
export async function startEmailChangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user?.email) return fail("not_authenticated");
  const res = await startEmailChange(await createClient(), { id: user.id, email: user.email }, fd.get("email"), fd.get("current_password"));
  if (!res.ok) return fail(res.code, res.fields);
  (await cookies()).delete(STEP_COOKIE);
  revalidatePath("/[locale]/settings", "page");
  return ok("email_code_sent");
}

/** E-mail: the code again (a new one, to the same new address). */
export async function resendEmailChangeAction(): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("not_authenticated");
  const res = await resendEmailChange(await createClient(), { id: user.id, email: user.email ?? "" });
  if (!res.ok) return fail(res.code);
  (await cookies()).delete(STEP_COOKIE);
  return ok("code_sent");
}

/** E-mail, step two: the code (server/account-change.ts); which address's code is still needed is kept in a cookie. */
export async function confirmEmailChangeAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user) return fail("not_authenticated");
  const jar = await cookies();
  const left = jar.get(STEP_COOKIE)?.value === "current" ? "current" : "new";
  const res = await confirmEmailChange(await createClient(), { id: user.id, email: user.email ?? "" }, fd.get("code"), left);
  if (!res.ok) return fail(res.code, res.fields);
  if (!res.done) {
    // Supabase waits for the other address's code too.
    jar.set(STEP_COOKIE, res.left, { httpOnly: true, sameSite: "lax", secure: process.env.NODE_ENV === "production", path: "/", maxAge: 60 * 60 });
    revalidatePath("/[locale]/settings", "page");
    return ok("email_code_other");
  }
  jar.delete(STEP_COOKIE);
  revalidatePath("/[locale]", "layout");
  // The form that asked for the code is gone once the address changed: the page says it instead.
  await goTo("/settings?email=changed#email");
  return ok("email_changed");
}

/**
 * Deleting one's own account (Settings → «حذف الحساب»; migration 0050). Asked
 * for: the word «حذف» and the password. The password is checked here (with the
 * sign-in limits); the server key then allows one deletion for 5 minutes, and
 * the deletion itself runs as the member, so the database also asks for the
 * second step when they have one, and refuses an admin of the site or a
 * venue's owner. Their files are then removed, and they are signed out.
 */
export async function deleteMyAccountAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = await getCurrentUser();
  if (!user?.email) return fail("not_authenticated");
  const supabase = await createClient();
  const result = await deleteOwnAccount(supabase, { id: user.id, email: user.email }, {
    confirm: String(fd.get("confirm") ?? ""),
    password: String(fd.get("current_password") ?? ""),
    reason: String(fd.get("reason") ?? ""),
  });
  if (!result.ok) return result.field ? fail("validation", { [result.field.name]: result.field.error }) : fail(result.code);
  // The account is gone: this clears the session cookies whatever the server answers.
  await supabase.auth.signOut({ scope: "local" }).catch(() => undefined);
  await goTo("/sign-in?account=deleted");
  return ok("account_deleted");
}
