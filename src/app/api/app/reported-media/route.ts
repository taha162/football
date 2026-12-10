import { NextResponse, type NextRequest } from "next/server";
import { body } from "@/lib/app-api";
import { MESSAGE_VIDEOS } from "@/lib/message-video";
import { createAdminClient } from "@/lib/supabase/admin";
import { appMember } from "@/lib/supabase/app-token";

export const dynamic = "force-dynamic";

/**
 * The phone app's reports page: the picture, voice note or video of reported
 * messages, as the site's admin/reports shows them. Ids that no report names
 * are ignored. Moderators aren't members
 * of the conversation, so the paths are read with the server key, only for a
 * moderator or admin; the signed links are made with the moderator's own
 * session, which the storage policies allow for moderators only.
 */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const { data: roles } = await member.supabase.from("user_roles").select("role").eq("user_id", member.user.id).in("role", ["admin", "moderator"]);
  if (!roles?.length) return NextResponse.json({ error: "forbidden" }, { status: 403 });
  const input = await body(request);
  const ids = (Array.isArray(input.message_ids) ? input.message_ids : [])
    .map((x) => Number(x))
    .filter((x) => Number.isSafeInteger(x) && x > 0)
    .slice(0, 100);
  const admin = createAdminClient();
  if (!ids.length || !admin) return NextResponse.json({ ok: true, media: {} });
  // Only messages someone reported: a moderator is not a member of the
  // conversation, so any other message's media stays private to its members.
  const { data: reports } = await admin
    .from("reports")
    .select("target_id")
    .eq("target_type", "message")
    .in("target_id", ids.map(String));
  const reported = [...new Set((reports ?? []).map((r) => Number(r.target_id)))].filter((x) => ids.includes(x));
  if (!reported.length) return NextResponse.json({ ok: true, media: {} });
  const { data: rows } = await admin.from("messages").select("*").in("id", reported);
  const media: Record<string, { image?: string; voice?: string; video?: string }> = {};
  const sign = async (bucket: string, path: string | null | undefined) => (path ? (await member.supabase.storage.from(bucket).createSignedUrl(path, 3600)).data?.signedUrl : undefined);
  for (const m of rows ?? []) {
    const entry = {
      image: await sign("message-images", m.image_path),
      voice: await sign("message-voice", m.voice_path),
      video: await sign(MESSAGE_VIDEOS, (m as { video_path?: string | null }).video_path),
    };
    if (entry.image || entry.voice || entry.video) media[String(m.id)] = entry;
  }
  return NextResponse.json({ ok: true, media });
}
