import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { dbErrorCode, uuid } from "@/lib/actions";
import { logger } from "@/lib/log";
import { isVideoSignature, isVideoType, MAX_POSTER_BYTES, MAX_VIDEO_BYTES, MESSAGE_VIDEOS, posterPathOf, VIDEO_PATH, videoExtensionOf } from "@/lib/message-video";
import { inspectImage, randomFileName, UPLOAD_CACHE_SECONDS } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database } from "@/lib/supabase/types";

/**
 * Sending a video in a conversation (migration 0045), shared by the site
 * (server/messages.ts) and the phone app (/api/app/video). `supabase` holds
 * the member's session (cookies or the app's token).
 */
type Db = SupabaseClient<Database>;

/**
 * Step one: the database says whether this member may send one here now (a
 * member, not locked, within the hourly limit); then a one-time link to upload
 * the file straight to storage, to a name chosen here in the conversation's
 * folder. The site's own server never carries the video: it refuses requests
 * over 4.5 MB.
 */
export async function beginVideoUpload(
  supabase: Db,
  conversationId: unknown,
  file: { type: unknown; size: unknown },
): Promise<{ ok: true; path: string; url: string } | { ok: false; error: string }> {
  const conv = uuid.safeParse(conversationId);
  if (!conv.success || !file || typeof file.size !== "number") return { ok: false, error: "invalid" };
  if (!isVideoType(file.type)) return { ok: false, error: "video_type_not_allowed" };
  if (!Number.isFinite(file.size) || file.size <= 0) return { ok: false, error: "file_missing" };
  if (file.size > MAX_VIDEO_BYTES) return { ok: false, error: "video_too_large" };
  const { error } = await supabase.rpc("begin_video_upload", { p_conversation_id: conv.data });
  if (error) return { ok: false, error: dbErrorCode(error, "begin_video_upload") };
  const admin = createAdminClient();
  if (!admin) return { ok: false, error: "generic" };
  const path = `${conv.data}/${randomFileName(videoExtensionOf(file.type))}`;
  const { data, error: signError } = await admin.storage.from(MESSAGE_VIDEOS).createSignedUploadUrl(path);
  if (signError || !data?.signedUrl) {
    logger.error("message_video_upload_link_failed", { message: signError?.message.slice(0, 120) ?? "no link" });
    return { ok: false, error: "upload_failed" };
  }
  return { ok: true, path, url: data.signedUrl };
}

/**
 * The first bytes of a stored file: storage answers a range request with just
 * those. Never waits more than 8 seconds (an unanswered check fails safe: the
 * file is removed and the member asked to try again).
 */
async function firstBytes(url: string, count = 64): Promise<Uint8Array> {
  const res = await fetch(url, { headers: { Range: `bytes=0-${count - 1}` }, signal: AbortSignal.timeout(8000) });
  // 206: the range; 200: a storage that ignores ranges (the whole file, cut here).
  if (res.status !== 206 && res.status !== 200) return new Uint8Array();
  return new Uint8Array(await res.arrayBuffer()).subarray(0, count);
}

/**
 * Step two: the uploaded video becomes a message. Its first bytes must be a
 * video's (not the name or type the sender gave); its still (a small JPEG made
 * on the sender's device) is stored beside it; then the database records the
 * message. Whatever fails, the uploaded files are removed again.
 */
export async function sendVideoMessage(
  supabase: Db,
  input: { conversation_id: unknown; video_path: unknown; body: unknown; video_seconds: unknown },
  poster: File | null,
): Promise<{ ok: true; id: number } | { ok: false; code: string; fields?: Record<string, string> }> {
  const conv = uuid.safeParse(input.conversation_id);
  const path = String(input.video_path ?? "");
  const body = typeof input.body === "string" ? input.body.trim() : "";
  if (!conv.success || !VIDEO_PATH.test(path) || !path.startsWith(`${conv.data}/`)) return { ok: false, code: "invalid" };
  if (body.length > 2000) return { ok: false, code: "validation", fields: { body: "too_long" } };
  // Its length, when the sender's device could tell (shown on the video).
  const seconds = Math.round(Number(input.video_seconds));
  const length = Number.isFinite(seconds) && seconds >= 1 && seconds <= 3600 ? seconds : null;
  // RLS: the conversation is visible only to its members.
  const { data: member } = await supabase.from("conversations").select("id, is_locked").eq("id", conv.data).maybeSingle();
  if (!member) return { ok: false, code: "conversation_not_found" };
  if (member.is_locked) return { ok: false, code: "conversation_locked" };
  const admin = createAdminClient();
  if (!admin) return { ok: false, code: "generic" };
  const storage = admin.storage.from(MESSAGE_VIDEOS);
  const discard = () => storage.remove([path, posterPathOf(path)]);
  const { data: link } = await storage.createSignedUrl(path, 60);
  const head = link?.signedUrl ? await firstBytes(link.signedUrl).catch(() => new Uint8Array()) : new Uint8Array();
  if (!isVideoSignature(head)) {
    await discard();
    return { ok: false, code: head.length ? "video_type_not_allowed" : "upload_failed" };
  }
  if (poster && poster.size <= MAX_POSTER_BYTES) {
    const still = await inspectImage(poster);
    if (still.ok && still.mime === "image/jpeg") {
      const { error: posterError } = await storage.upload(posterPathOf(path), still.bytes, {
        cacheControl: UPLOAD_CACHE_SECONDS,
        contentType: "image/jpeg",
        upsert: false,
      });
      // The still is a nicety: the video is sent without it.
      if (posterError) logger.warn("message_video_poster_failed", { message: posterError.message.slice(0, 120) });
    }
  }
  const { data, error } = await supabase.rpc("send_message", {
    p_conversation_id: conv.data,
    p_body: body,
    p_video_path: path,
    ...(length ? { p_video_seconds: length } : {}),
  });
  if (error) {
    await discard();
    return { ok: false, code: dbErrorCode(error, "send_message") };
  }
  return { ok: true, id: data as number };
}
