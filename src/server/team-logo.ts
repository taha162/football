import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dbErrorCode } from "@/lib/actions";
import { logger } from "@/lib/log";
import { inspectImage, isPubliclyServed, randomFileName, UPLOAD_CACHE_SECONDS } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

/**
 * A team's new logo, as the member whose session `supabase` carries (the
 * site's cookies or the phone app's token): checked by its first bytes,
 * stored in the team's folder (the storage rules let only its managers write
 * there), set on the team (set_team_logo checks the manager again), and the
 * old one removed. Shared by the site (server/teams/actions.ts) and the app
 * (/api/app/team-logo).
 */
export async function uploadTeamLogo(supabase: SupabaseClient<Database>, teamId: string, file: File): Promise<{ ok: true; path: string } | { ok: false; code: string }> {
  const img = await inspectImage(file);
  if (!img.ok) return { ok: false, code: img.error };
  const { data: team } = await supabase.from("teams").select("logo_path").eq("id", teamId).maybeSingle();
  const path = `${teamId}/${randomFileName(img.ext)}`;
  const { error: upErr } = await supabase.storage.from("team-logos").upload(path, img.bytes, { cacheControl: UPLOAD_CACHE_SECONDS, contentType: img.mime });
  if (upErr) return { ok: false, code: "upload_failed" };
  if (!(await isPubliclyServed("team-logos", path))) {
    await removeTeamFile(teamId, path);
    logger.error("storage_not_public", { bucket: "team-logos" });
    return { ok: false, code: "storage_not_public" };
  }
  const { error } = await supabase.rpc("set_team_logo", { p_team_id: teamId, p_path: path });
  if (error) {
    await removeTeamFile(teamId, path);
    return { ok: false, code: dbErrorCode(error, "set_team_logo") };
  }
  if (team?.logo_path) await removeTeamFile(teamId, team.logo_path);
  return { ok: true, path };
}

/**
 * A logo file that is no longer used. Storage lets a member delete only what
 * they can also list, and nobody lists the logos (they are served by their
 * public address), so the server key removes it, and only from the team's folder.
 */
async function removeTeamFile(teamId: string, path: string) {
  if (!path.startsWith(`${teamId}/`) || path.includes("..")) return;
  const admin = createAdminClient();
  if (!admin) return;
  const { error } = await admin.storage.from("team-logos").remove([path]);
  if (error) logger.warn("team_logo_remove_failed", { message: error.message.slice(0, 120) });
}
