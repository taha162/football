import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dbErrorCode } from "@/lib/actions";
import { logger } from "@/lib/log";
import { inspectImage, isPubliclyServed, randomFileName, UPLOAD_CACHE_SECONDS } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

const GROUP_PHOTOS = "group-photos";

/**
 * A group's photo (migration 0048), as the member whose session `supabase`
 * carries (the site's cookies or the phone app's token): checked by its first
 * bytes, stored by the server in the group's folder once the member is seen
 * to be its admin, then set by the database, which checks the admin again;
 * the photo it replaced is removed. Shared by the site (server/groups.ts)
 * and the app (/api/app/group-photo).
 */
export async function setGroupPhoto(supabase: SupabaseClient<Database>, group: string, file: File): Promise<{ ok: true } | { ok: false; code: string }> {
  const img = await inspectImage(file);
  if (!img.ok) return { ok: false, code: img.error };
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false, code: "not_authenticated" };
  const { data: member } = await supabase.from("conversation_members").select("role").eq("conversation_id", group).eq("user_id", auth.user.id).maybeSingle();
  if ((member as { role?: string } | null)?.role !== "admin") return { ok: false, code: "not_group_admin" };
  const admin = createAdminClient();
  if (!admin) return { ok: false, code: "generic" };
  const storage = admin.storage.from(GROUP_PHOTOS);
  const path = `${group}/${randomFileName(img.ext)}`;
  const { error: upError } = await storage.upload(path, img.bytes, { cacheControl: UPLOAD_CACHE_SECONDS, contentType: img.mime, upsert: false });
  if (upError) {
    // Before migration 0048 there is no such bucket.
    if (/bucket not found/i.test(upError.message)) return { ok: false, code: "feature_not_ready" };
    logger.error("group_photo_upload_failed", { message: upError.message.slice(0, 120) });
    return { ok: false, code: "upload_failed" };
  }
  if (!(await isPubliclyServed(GROUP_PHOTOS, path))) {
    await storage.remove([path]);
    logger.error("storage_not_public", { bucket: GROUP_PHOTOS });
    return { ok: false, code: "storage_not_public" };
  }
  const { data: previous, error } = await supabase.rpc("set_group_photo", { p_conversation_id: group, p_path: path });
  if (error) {
    await storage.remove([path]);
    return { ok: false, code: dbErrorCode(error, "set_group_photo") };
  }
  if (typeof previous === "string" && previous) await storage.remove([previous]);
  return { ok: true };
}

/** No photo any more (admins; the database checks): the old file is removed too. */
export async function removeGroupPhoto(supabase: SupabaseClient<Database>, group: string): Promise<{ ok: true } | { ok: false; code: string }> {
  // The generated types don't model nullable arguments; null removes the photo.
  const { data: previous, error } = await supabase.rpc("set_group_photo", { p_conversation_id: group, p_path: null as unknown as string });
  if (error) return { ok: false, code: dbErrorCode(error, "set_group_photo") };
  if (typeof previous === "string" && previous) await createAdminClient()?.storage.from(GROUP_PHOTOS).remove([previous]);
  return { ok: true };
}
