"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { getLocale } from "next-intl/server";
import { z } from "zod";
import { redirect } from "@/i18n/navigation";
import { isLocale } from "@/i18n/routing";
import { dbErrorCode, fail, ok, str, uuid, type ActionState } from "@/lib/actions";
import { removeMessageFiles } from "@/lib/message-files";
import { createClient } from "@/lib/supabase/server";
import { drainPush, pushEnabled } from "@/server/push";
import { sendMessage } from "@/server/message-send";
import { beginVideoUpload, sendVideoMessage } from "@/server/video-core";


/**
 * Sends text and/or one attachment: a picture, a location or a voice note.
 * Files are checked by their first bytes, stored in the private bucket under
 * the conversation's folder only after the sender is seen to belong to the
 * conversation, and removed again if the message can't be sent.
 */
export async function sendMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const result = await sendMessage(await createClient(), fd);
  if (!result.ok) return fail(result.code, result.fields);
  revalidatePath("/[locale]/messages", "layout");
  // The others' phones hear of it now, once the answer is on its way (migration 0051).
  if (pushEnabled()) after(() => drainPush().then(() => undefined));
  return ok(undefined, result.id);
}

/** Step one of sending a video (server/video-core.ts, shared with the phone app). */
export async function startVideoUpload(
  conversationId: string,
  file: { type: string; size: number },
): Promise<{ ok: true; path: string; url: string } | { ok: false; error: string }> {
  return beginVideoUpload(await createClient(), conversationId, file);
}

/** Step two: the uploaded video becomes a message (server/video-core.ts). */
export async function sendVideoMessageAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const poster = fd.get("poster");
  const res = await sendVideoMessage(
    await createClient(),
    { conversation_id: fd.get("conversation_id"), video_path: fd.get("video_path"), body: str(fd, "body") ?? "", video_seconds: fd.get("video_seconds") },
    poster instanceof File && poster.size > 0 ? poster : null,
  );
  if (!res.ok) return fail(res.code, res.fields);
  revalidatePath("/[locale]/messages", "layout");
  // The others' phones hear of it now, once the answer is on its way (migration 0051).
  if (pushEnabled()) after(() => drainPush().then(() => undefined));
  return ok(undefined, res.id);
}

export async function markConversationReadAction(conversationId: string): Promise<void> {
  if (!uuid.safeParse(conversationId).success) return;
  const supabase = await createClient();
  await supabase.rpc("mark_conversation_read", { p_conversation_id: conversationId });
}

/** The sender deletes their message: everyone then sees «رسالة محذوفة», and its files are removed. */
export async function deleteMessage(messageId: number): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Number.isSafeInteger(messageId) || messageId < 1) return { ok: false, error: "invalid" };
  const supabase = await createClient();
  const { data: before } = await supabase.from("messages").select("*").eq("id", messageId).maybeSingle();
  const { error } = await supabase.rpc("delete_message", { p_message_id: messageId });
  if (error) return { ok: false, error: dbErrorCode(error, "delete_message") };
  // The message no longer points at its files; remove them too.
  await removeMessageFiles(before);
  return { ok: true };
}

/** The sender corrects their message's text; it's then marked «معدّلة» for everyone. */
export async function editMessage(messageId: number, body: string): Promise<{ ok: true } | { ok: false; error: string }> {
  if (!Number.isSafeInteger(messageId) || messageId < 1 || typeof body !== "string") return { ok: false, error: "invalid" };
  const text = body.trim();
  if (text.length < 1 || text.length > 2000) return { ok: false, error: "invalid_message" };
  const supabase = await createClient();
  const { error } = await supabase.rpc("edit_message", { p_message_id: messageId, p_body: text });
  if (error) return { ok: false, error: dbErrorCode(error, "edit_message") };
  return { ok: true };
}

const prefChange = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("pin"), value: z.boolean() }),
  // 8 hours, a week, always (-1), or unmute (0).
  z.object({ kind: z.literal("mute"), hours: z.union([z.literal(0), z.literal(8), z.literal(168), z.literal(-1)]) }),
  z.object({ kind: z.literal("favorite"), value: z.boolean() }),
  z.object({ kind: z.literal("nickname"), value: z.string().max(40) }),
  z.object({ kind: z.literal("clear") }),
]);
export type ConversationPrefChange = z.infer<typeof prefChange>;

/**
 * The member's own settings for a conversation, from a long press on it in the
 * list (migration 0040): pin, mute, favourite, a nickname, or delete it for
 * themselves. The database checks they belong to the conversation.
 */
export async function updateConversationPref(conversationId: string, change: ConversationPrefChange): Promise<{ ok: true } | { ok: false; error: string }> {
  const id = uuid.safeParse(conversationId);
  const parsed = prefChange.safeParse(change);
  if (!id.success || !parsed.success) return { ok: false, error: "invalid" };
  const v = parsed.data;
  const p_conversation_id = id.data;
  const supabase = await createClient();
  const { error } =
    v.kind === "pin"
      ? await supabase.rpc("pin_conversation", { p_conversation_id, p_pinned: v.value })
      : v.kind === "mute"
        ? await supabase.rpc("mute_conversation", { p_conversation_id, p_hours: v.hours })
        : v.kind === "favorite"
          ? await supabase.rpc("favorite_conversation", { p_conversation_id, p_favorite: v.value })
          : v.kind === "nickname"
            ? await supabase.rpc("set_conversation_nickname", { p_conversation_id, p_nickname: v.value.trim() })
            : await supabase.rpc("clear_conversation", { p_conversation_id });
  if (error) return { ok: false, error: dbErrorCode(error, `conversation_${v.kind}`) };
  revalidatePath("/[locale]/messages", "layout");
  return { ok: true };
}

export async function startDirectConversationAction(_: ActionState, fd: FormData): Promise<ActionState> {
  const user = uuid.safeParse(fd.get("user_id"));
  if (!user.success) return fail("invalid");
  const supabase = await createClient();
  const { data, error } = await supabase.rpc("start_direct_conversation", { p_user_id: user.data });
  if (error) return fail(dbErrorCode(error, "start_direct_conversation"));
  const l = await getLocale();
  redirect({ href: `/messages/${data as string}`, locale: isLocale(l) ? l : "ar" });
  return ok();
}
