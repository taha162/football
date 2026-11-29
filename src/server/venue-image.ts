import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dbErrorCode } from "@/lib/actions";
import { logger } from "@/lib/log";
import { inspectImage, isPubliclyServed, randomFileName, UPLOAD_CACHE_SECONDS } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

/**
 * A venue's photos, as the member whose session `supabase` carries (the
 * site's cookies or the phone app's token), shared by the site
 * (server/venues/actions.ts) and the app (/api/app/venue-image). A photo is
 * checked by its first bytes and stored in the venue's folder (the storage
 * rules let only its managers write there), then added (or made the cover)
 * by the database, which checks the manager again.
 */
export async function uploadVenueImage(supabase: SupabaseClient<Database>, venue: string, file: File, asCover: boolean): Promise<{ ok: true } | { ok: false; code: string }> {
  const img = await inspectImage(file);
  if (!img.ok) return { ok: false, code: img.error };
  const path = `${venue}/${randomFileName(img.ext)}`;
  const { error: upErr } = await supabase.storage.from("venue-images").upload(path, img.bytes, { cacheControl: UPLOAD_CACHE_SECONDS, contentType: img.mime });
  if (upErr) return { ok: false, code: "upload_failed" };
  if (!(await isPubliclyServed("venue-images", path))) {
    await removeVenueFile(venue, path);
    logger.error("storage_not_public", { bucket: "venue-images" });
    return { ok: false, code: "storage_not_public" };
  }
  const { error } = asCover ? await supabase.rpc("set_venue_cover", { p_venue_id: venue, p_path: path }) : await supabase.rpc("add_venue_image", { p_venue_id: venue, p_path: path });
  if (error) {
    await removeVenueFile(venue, path);
    return { ok: false, code: dbErrorCode(error, "add_venue_image") };
  }
  return { ok: true };
}

/** A photo taken off the venue (the database checks the manager and says which file it was); the file goes too. */
export async function removeVenueImage(supabase: SupabaseClient<Database>, imageId: string): Promise<{ ok: true; venue: string | null } | { ok: false; code: string }> {
  const { data: path, error } = await supabase.rpc("remove_venue_image", { p_image_id: imageId });
  if (error) return { ok: false, code: dbErrorCode(error, "remove_venue_image") };
  const venue = typeof path === "string" ? path.split("/")[0] : null;
  if (typeof path === "string" && venue) await removeVenueFile(venue, path);
  return { ok: true, venue };
}

/**
 * Storage lets a member delete only what they can also list, and nobody lists
 * venue photos (they are served by their public address), so the server key
 * removes them, and only from the venue's folder.
 */
async function removeVenueFile(venue: string, path: string) {
  if (!path.startsWith(`${venue}/`) || path.includes("..")) return;
  const admin = createAdminClient();
  if (!admin) return;
  const { error } = await admin.storage.from("venue-images").remove([path]);
  if (error) logger.warn("venue_image_remove_failed", { message: error.message.slice(0, 120) });
}
