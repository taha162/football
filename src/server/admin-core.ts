import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dbErrorCode, uuid } from "@/lib/actions";
import { logger } from "@/lib/log";
import { DELETE_WORD } from "@/lib/member-deletion";
import { removeMessageFiles } from "@/lib/message-files";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";
import { memberVideoFiles, removeMemberFiles, type MemberFiles } from "@/server/member-files";

/**
 * The admin and moderator actions, shared by the site (server/admin.ts) and
 * the phone app (/api/app/admin). Every one is authorized again by the
 * database (require_admin / require_moderator); the server key is used only
 * after the database accepted the action. `supabase` holds the member's
 * session; `input` is untrusted (checked here).
 */

type Db = SupabaseClient<Database>;
export type AdminOutcome = { ok: true; message: string } | { ok: false; code: string; fields?: Record<string, string> };
type Input = Record<string, unknown>;
const text = (v: unknown, max = 1000) => (typeof v === "string" && v.trim() ? v.trim().slice(0, max) : undefined);
const invalid: AdminOutcome = { ok: false, code: "invalid" };

/** Calls an admin RPC; someone without the role trying one is a security event, not just a failed form. */
async function run(supabase: Db, fn: string, args: Record<string, unknown>, success: string): Promise<AdminOutcome> {
  const { error } = await supabase.rpc(fn as never, args as never);
  if (error) {
    const code = dbErrorCode(error, fn);
    if (code === "forbidden" || code === "not_authenticated" || code === "mfa_required") {
      const { data } = await supabase.auth.getUser();
      logger.warn("admin_action_refused", { action: fn, code, by: data.user?.id ?? null });
    }
    return { ok: false, code };
  }
  return { ok: true, message: success };
}

/** Suspends or restores a member; then (with the server key) blocks or unblocks their sign-in too. */
export async function setUserStatus(supabase: Db, input: Input): Promise<AdminOutcome> {
  const user = uuid.safeParse(input.user_id);
  const status = z.enum(["active", "suspended"]).safeParse(input.status);
  if (!user.success || !status.success) return invalid;
  const res = await run(supabase, "admin_set_user_status", { p_user_id: user.data, p_status: status.data, p_reason: text(input.reason) }, status.data === "suspended" ? "user_suspended" : "user_restored");
  if (res.ok) {
    // The database already blocks every action of suspended users regardless.
    const adminClient = createAdminClient();
    if (adminClient) {
      const { error } = await adminClient.auth.admin.updateUserById(user.data, { ban_duration: status.data === "suspended" ? "876000h" : "none" });
      if (error) logger.warn("auth_ban_failed", { status: error.status });
    }
  }
  return res;
}

/**
 * Someone lost the phone with their authenticator app: an admin removes it.
 * The database authorizes it (admins only, never their own) and records it
 * first; the factors are then deleted through the Auth admin API.
 */
export async function resetSecondFactor(supabase: Db, input: Input): Promise<AdminOutcome> {
  const user = uuid.safeParse(input.user_id);
  if (!user.success) return invalid;
  const adminClient = createAdminClient();
  if (!adminClient) {
    logger.error("second_factor_reset_failed", { hint: "SUPABASE_SERVICE_ROLE_KEY is not set" });
    return { ok: false, code: "generic" };
  }
  const res = await run(supabase, "admin_reset_second_factor", { p_user_id: user.data, p_reason: text(input.reason) }, "second_factor_reset");
  if (!res.ok) return res;
  const { data, error } = await adminClient.auth.admin.mfa.listFactors({ userId: user.data });
  if (error) {
    logger.error("second_factor_reset_failed", { status: error.status, code: error.code });
    return { ok: false, code: "generic" };
  }
  for (const factor of data.factors) {
    const { error: deleteError } = await adminClient.auth.admin.mfa.deleteFactor({ id: factor.id, userId: user.data });
    if (deleteError) {
      logger.error("second_factor_reset_failed", { status: deleteError.status, code: deleteError.code });
      return { ok: false, code: "generic" };
    }
  }
  logger.info("second_factor_reset", { user: user.data });
  return res;
}

/** Whether the signed-in member holds the admin role (to read files with the server key; the database checks again). */
async function isAdmin(supabase: Db): Promise<boolean> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return false;
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id).eq("role", "admin").maybeSingle();
  return Boolean(data);
}

/**
 * Deletes a member completely. The database decides who may (admins only,
 * after the second step; never oneself, an admin or a venue's owner), does it
 * in one transaction, records it, and says which files were the member's;
 * those are then removed from Storage.
 */
export async function deleteMember(supabase: Db, input: Input): Promise<AdminOutcome> {
  const user = uuid.safeParse(input.user_id);
  if (!user.success) return invalid;
  if (input.confirm !== DELETE_WORD) return { ok: false, code: "validation", fields: { confirm: "delete_word" } };
  // Their videos (and stills): read first, as the deletion takes their messages with it (migration 0045).
  const videos = (await isAdmin(supabase)) ? await memberVideoFiles(user.data) : [];
  const { data, error } = await supabase.rpc("admin_delete_user", { p_user_id: user.data, p_reason: text(input.reason) ?? "" });
  if (error) {
    const code = dbErrorCode(error, "admin_delete_user");
    if (code === "forbidden" || code === "not_authenticated" || code === "mfa_required") {
      const { data: me } = await supabase.auth.getUser();
      logger.warn("admin_action_refused", { action: "admin_delete_user", code, by: me.user?.id ?? null });
    }
    return { ok: false, code };
  }
  const left = await removeMemberFiles(((data ?? {}) as { files?: MemberFiles }).files ?? {}, videos);
  const { data: me } = await supabase.auth.getUser();
  logger.info("admin_user_deleted", { user: user.data, by: me.user?.id ?? null, files_left: left });
  if (left > 0) logger.error("admin_user_files_left", { user: user.data, count: left });
  return { ok: true, message: "member_deleted" };
}

export async function setRole(supabase: Db, input: Input): Promise<AdminOutcome> {
  const user = uuid.safeParse(input.user_id);
  const role = z.enum(["admin", "moderator"]).safeParse(input.role);
  if (!user.success || !role.success) return invalid;
  return run(supabase, "admin_set_role", { p_user_id: user.data, p_role: role.data, p_grant: input.grant === true || input.grant === "1" }, "role_updated");
}

export async function setHidden(supabase: Db, input: Input): Promise<AdminOutcome> {
  const entity = z.enum(["match", "team", "venue", "tournament", "review"]).safeParse(input.entity_type);
  const id = uuid.safeParse(input.entity_id);
  if (!entity.success || !id.success) return invalid;
  const hidden = input.hidden === true || input.hidden === "1";
  return run(supabase, "admin_set_hidden", { p_entity_type: entity.data, p_entity_id: id.data, p_hidden: hidden, p_reason: text(input.reason) }, hidden ? "content_hidden" : "content_restored");
}

export async function removeMessage(supabase: Db, input: Input): Promise<AdminOutcome> {
  const id = z.coerce.number().int().positive().safeParse(input.message_id);
  if (!id.success) return invalid;
  // Moderators needn't belong to the conversation: read the files' paths with the server key.
  const admin = createAdminClient();
  const { data: before } = admin ? await admin.from("messages").select("*").eq("id", id.data).maybeSingle() : { data: null };
  const result = await run(supabase, "admin_remove_message", { p_message_id: id.data, p_reason: text(input.reason) }, "message_removed");
  // Only once the database accepted the removal (the caller is a moderator).
  if (result.ok) await removeMessageFiles(before);
  return result;
}

export async function setVerification(supabase: Db, input: Input): Promise<AdminOutcome> {
  const venue = uuid.safeParse(input.venue_id);
  const status = z.enum(["unverified", "pending", "verified", "rejected"]).safeParse(input.status);
  if (!venue.success || !status.success) return invalid;
  return run(supabase, "admin_set_venue_verification", { p_venue_id: venue.data, p_status: status.data, p_note: text(input.note) }, "verification_updated");
}

export async function updateReport(supabase: Db, input: Input): Promise<AdminOutcome> {
  const report = uuid.safeParse(input.report_id);
  const status = z.enum(["open", "in_review", "resolved", "dismissed"]).safeParse(input.status);
  if (!report.success || !status.success) return invalid;
  return run(supabase, "admin_update_report", { p_report_id: report.data, p_status: status.data, p_note: text(input.note) }, "report_updated");
}

export async function cancelMatchAsModerator(supabase: Db, input: Input): Promise<AdminOutcome> {
  const id = uuid.safeParse(input.match_id);
  if (!id.success) return invalid;
  return run(supabase, "cancel_match", { p_match_id: id.data, p_reason: text(input.reason) }, "match_cancelled");
}

export async function updateSetting(supabase: Db, input: Input): Promise<AdminOutcome> {
  const key = z.string().regex(/^[a-z0-9_.]{3,80}$/).safeParse(input.key);
  const raw = typeof input.value === "string" ? input.value : null;
  if (!key.success || raw == null) return invalid;
  let value: unknown;
  try {
    value = JSON.parse(raw);
  } catch {
    return { ok: false, code: "validation", fields: { value: "invalid_json" } };
  }
  return run(supabase, "admin_update_setting", { p_key: key.data, p_value: value }, "setting_updated");
}

export async function upsertArea(supabase: Db, input: Input): Promise<AdminOutcome> {
  const parsed = z
    .object({ id: uuid.optional(), city_id: uuid, slug: z.string().regex(/^[a-z0-9-]{2,60}$/, "invalid_slug"), name_en: z.string().trim().min(2).max(80), name_ar: z.string().trim().min(2).max(80) })
    .safeParse({ id: text(input.id), city_id: input.city_id, slug: input.slug, name_en: input.name_en, name_ar: input.name_ar });
  if (!parsed.success) return { ok: false, code: "validation", fields: { slug: "invalid" } };
  const v = parsed.data;
  return run(supabase, "admin_upsert_area", { p_id: v.id ?? null, p_city_id: v.city_id, p_slug: v.slug, p_name_en: v.name_en, p_name_ar: v.name_ar, p_is_active: input.is_active !== "0" && input.is_active !== false }, "area_saved");
}

export async function upsertCity(supabase: Db, input: Input): Promise<AdminOutcome> {
  const parsed = z
    .object({
      id: uuid.optional(),
      slug: z.string().regex(/^[a-z0-9-]{2,60}$/, "invalid_slug"),
      name_en: z.string().trim().min(2).max(80),
      name_ar: z.string().trim().min(2).max(80),
      country_code: z.string().regex(/^[A-Za-z]{2}$/),
      timezone: z.string().min(3).max(60),
      currency: z.string().regex(/^[A-Za-z]{3}$/),
    })
    .safeParse({ id: text(input.id), slug: input.slug, name_en: input.name_en, name_ar: input.name_ar, country_code: input.country_code, timezone: input.timezone, currency: input.currency });
  if (!parsed.success) return { ok: false, code: "validation", fields: { slug: "invalid" } };
  const v = parsed.data;
  return run(
    supabase,
    "admin_upsert_city",
    { p_id: v.id ?? null, p_slug: v.slug, p_name_en: v.name_en, p_name_ar: v.name_ar, p_country_code: v.country_code, p_timezone: v.timezone, p_currency: v.currency, p_is_active: input.is_active !== "0" && input.is_active !== false },
    "city_saved",
  );
}

/** Each action by name, for the app's endpoint. */
export const ADMIN_OPS = {
  set_user_status: setUserStatus,
  reset_second_factor: resetSecondFactor,
  delete_member: deleteMember,
  set_role: setRole,
  set_hidden: setHidden,
  remove_message: removeMessage,
  set_verification: setVerification,
  update_report: updateReport,
  cancel_match: cancelMatchAsModerator,
  update_setting: updateSetting,
  upsert_area: upsertArea,
  upsert_city: upsertCity,
} as const;
