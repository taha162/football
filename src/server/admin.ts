"use server";

import { revalidatePath } from "next/cache";
import { getLocale } from "next-intl/server";
import { redirect } from "@/i18n/navigation";
import { fail, ok, type ActionState } from "@/lib/actions";
import { createClient } from "@/lib/supabase/server";
import {
  cancelMatchAsModerator,
  deleteMember,
  removeMessage,
  resetSecondFactor,
  setHidden,
  setRole,
  setUserStatus,
  setVerification,
  updateReport,
  updateSetting,
  upsertArea,
  upsertCity,
  type AdminOutcome,
} from "@/server/admin-core";


/** All admin actions authorize the caller in the database (server/admin-core.ts, shared with the phone app). */
async function done(result: AdminOutcome): Promise<ActionState> {
  if (!result.ok) return fail(result.code, result.fields);
  revalidatePath("/[locale]/admin", "layout");
  return ok(result.message);
}

const form = (fd: FormData) => Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string")) as Record<string, string>;

export async function setUserStatusAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await setUserStatus(await createClient(), form(fd)));
}

/** Someone lost the phone with their authenticator app: an admin removes it so they can sign in with the password alone. */
export async function resetSecondFactorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await resetSecondFactor(await createClient(), form(fd)));
}

/** Deletes a member completely (Admin → Users → «حذف نهائي»); see deleteMember. */
export async function deleteMemberAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const result = await deleteMember(await createClient(), form(fd));
  if (!result.ok) return fail(result.code, result.fields);
  revalidatePath("/[locale]/admin", "layout");
  redirect({ href: { pathname: "/admin/users", query: { deleted: "1" } }, locale: await getLocale() });
  return ok("member_deleted");
}

export async function setRoleAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await setRole(await createClient(), form(fd)));
}

export async function setHiddenAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await setHidden(await createClient(), form(fd)));
}

export async function removeMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await removeMessage(await createClient(), form(fd)));
}

export async function setVerificationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await setVerification(await createClient(), form(fd)));
}

export async function updateReportAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await updateReport(await createClient(), form(fd)));
}

export async function cancelMatchAsModeratorAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await cancelMatchAsModerator(await createClient(), form(fd)));
}

export async function updateSettingAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await updateSetting(await createClient(), form(fd)));
}

export async function upsertAreaAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await upsertArea(await createClient(), { ...form(fd), is_active: fd.get("is_active") === "0" ? "0" : "1" }));
}

export async function upsertCityAction(_: ActionState, fd: FormData): Promise<ActionState> {
  return done(await upsertCity(await createClient(), { ...form(fd), is_active: fd.get("is_active") === "0" ? "0" : "1" }));
}

