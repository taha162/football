import "server-only";
import { getTranslations } from "next-intl/server";
import { formatDateTime } from "@/lib/format";
import { logger } from "@/lib/log";
import { notificationArgs, notificationHref } from "@/lib/notifications";
import { apnsConfig, apnsSession, sendApns, sendApnsVoip } from "@/lib/push/apns";
import { fcmConfig, sendFcm, sendFcmData } from "@/lib/push/fcm";
import type { PushMessage, PushResult } from "@/lib/push/types";
import { publicStorageUrl } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import { registerPushWakeup, wakeAgain } from "@/server/push-wakeup";

/**
 * Sends what waits in the push queue (migration 0051) to the members' phones:
 * Android through Firebase, iPhone through Apple. Called right after a member
 * sends a message, by /api/push (the database's wake-up, when set), and by the
 * scheduled job. Each queued item is handed out once (claim_push_batch), so
 * calls at the same time never send it twice. Best effort, as any push.
 *
 * The texts are the bell's (notifications.*) and, for a message, the sender's
 * name with the message or what it carried, as in the list of conversations.
 *
 * A call (migration 0054) rings as the phone's own incoming call: a VoIP push
 * to an iPhone's PushKit token ('ios_voip'), a data message to Android (the
 * app's service shows the call screen). An iPhone without a PushKit token
 * (an older app) gets an ordinary notification instead. When a call stops
 * ringing, Android phones are told so ('call_end').
 */

type Platform = "android" | "ios" | "ios_voip";
type Claimed = { kind: string; ref: string; user_id: string; devices: { token: string; platform: Platform }[] | null };

/** A call to ring: what the phone's call screen shows. */
type CallPush = { id: string; callerId: string; caller: string; avatar: string | null; conversationId: string };
type Outgoing = { alert: PushMessage } | { call: CallPush } | { callEnd: string } | null;

/** A call rings for 45 seconds: one older than a minute isn't sent. */
const CALL_FRESH_MS = 60_000;

const LOCALE = "ar";

/** Whether the site can send to phones at all (FIREBASE_SERVICE_ACCOUNT, or the APNS_* keys). */
export function pushEnabled(): boolean {
  return Boolean(fcmConfig() || apnsConfig());
}
const BATCH = 200;

/**
 * Sends batches until the queue is empty or [budgetMs] has passed; when more
 * is still waiting (a notification to everyone), the database wakes the site
 * again for the next round (migration 0062).
 */
export async function drainPush({ budgetMs = 8_000 }: { budgetMs?: number } = {}): Promise<{ sent: number; gone: number; failed: number }> {
  const totals = { sent: 0, gone: 0, failed: 0 };
  const service = createAdminClient();
  if (!service) return totals;
  // The database learns where to wake this site (production, once per instance).
  await registerPushWakeup();
  const fcm = fcmConfig();
  const apns = apnsConfig();
  const started = Date.now();
  let more = false;
  while (Date.now() - started < budgetMs) {
    const { data, error } = await service.rpc("claim_push_batch", { p_limit: BATCH });
    if (error) {
      // Before migration 0051 the function is missing: nothing to send.
      if (error.code !== "PGRST202") logger.error("push_claim_failed", { code: error.code });
      more = false;
      break;
    }
    const batch = (data ?? []) as Claimed[];
    more = batch.length >= BATCH;
    if (!batch.length) break;
    // Without the keys there is nothing to send with: what was claimed is dropped (the scheduled job keeps the queue empty).
    if (!fcm && !apns) continue;
    const messages = await render(service, batch);
    const session = apns && batch.some((b) => b.devices?.some((d) => d.platform !== "android")) ? apnsSession(apns) : null;
    session?.on("error", () => undefined);
    const gone: string[] = [];
    const jobs: (() => Promise<void>)[] = [];
    /** How [message] goes to [device], or null when it doesn't go to that kind of phone. */
    const sender = (message: NonNullable<Outgoing>, device: { token: string; platform: Platform }, hasVoip: boolean): (() => Promise<PushResult>) | null => {
      const { token, platform } = device;
      if ("alert" in message) {
        if (platform === "android" && fcm) return () => sendFcm(fcm, token, message.alert);
        if (platform === "ios" && apns && session) return () => sendApns(apns, session, token, message.alert);
        return null;
      }
      if ("call" in message) {
        const call = message.call;
        if (platform === "ios_voip" && apns && session) {
          return () =>
            sendApnsVoip(apns, session, token, {
              id: call.id,
              nameCaller: call.caller,
              handle: call.caller,
              avatar: call.avatar ?? "",
              callerId: call.callerId,
              conversationId: call.conversationId,
            });
        }
        if (platform === "android" && fcm) {
          return () =>
            sendFcmData(
              fcm,
              token,
              { type: "call", id: call.id, caller: call.caller, avatar: call.avatar ?? "", caller_id: call.callerId, conversation_id: call.conversationId },
              45,
            );
        }
        if (platform === "ios" && !hasVoip && apns && session) {
          return () => sendApns(apns, session, token, { title: call.caller, body: "مكالمة صوتية واردة", href: `/messages/${call.conversationId}`, tag: `call:${call.id}` });
        }
        return null;
      }
      if (platform === "android" && fcm) return () => sendFcmData(fcm, token, { type: "call_end", id: message.callEnd }, 60);
      return null;
    };
    batch.forEach((item, i) => {
      const message = messages[i];
      if (!message) return;
      const devices = item.devices ?? [];
      const hasVoip = devices.some((d) => d.platform === "ios_voip");
      for (const device of devices) {
        const send = sender(message, device, hasVoip);
        if (!send) continue;
        jobs.push(async () => {
          let result: PushResult = "failed";
          try {
            result = await send();
          } catch {
            result = "failed";
          }
          totals[result] += 1;
          if (result === "gone") gone.push(device.token);
        });
      }
    });
    // A few at a time.
    for (let i = 0; i < jobs.length; i += 20) await Promise.all(jobs.slice(i, i + 20).map((job) => job()));
    session?.close();
    if (gone.length) await service.rpc("forget_push_tokens", { p_tokens: gone });
  }
  if (more) await wakeAgain();
  if (totals.failed) logger.warn("push_failed", totals);
  return totals;
}

/** The text for each claimed item (null: nothing to send any more, e.g. the message was deleted). */
async function render(service: NonNullable<ReturnType<typeof createAdminClient>>, batch: Claimed[]): Promise<Outgoing[]> {
  const [alerts, calls] = await Promise.all([renderAlerts(service, batch), renderCalls(service, batch)]);
  return batch.map((item, i): Outgoing => {
    if (item.kind === "call_end") return { callEnd: item.ref };
    if (item.kind === "call") {
      const call = calls.get(item.ref);
      return call ? { call } : null;
    }
    const alert = alerts[i];
    return alert ? { alert } : null;
  });
}

/** The calls still ringing, with who calls. */
async function renderCalls(service: NonNullable<ReturnType<typeof createAdminClient>>, batch: Claimed[]): Promise<Map<string, CallPush>> {
  const ids = batch.filter((b) => b.kind === "call").map((b) => b.ref);
  if (!ids.length) return new Map();
  const { data: rows } = await service.from("calls").select("id, status, created_at, caller_id, conversation_id").in("id", ids);
  const ringing = (rows ?? []).filter((r) => r.status === "ringing" && Date.now() - new Date(r.created_at).getTime() < CALL_FRESH_MS);
  if (!ringing.length) return new Map();
  const { data: callers } = await service.from("profiles").select("id, display_name, avatar_path").in("id", [...new Set(ringing.map((r) => r.caller_id))]);
  const who = new Map((callers ?? []).map((p) => [p.id, p]));
  return new Map(
    ringing.map((r) => {
      const p = who.get(r.caller_id);
      return [r.id, { id: r.id, callerId: r.caller_id, caller: p?.display_name || "الملعب", avatar: publicStorageUrl("avatars", p?.avatar_path), conversationId: r.conversation_id }];
    }),
  );
}

async function renderAlerts(service: NonNullable<ReturnType<typeof createAdminClient>>, batch: Claimed[]): Promise<(PushMessage | null)[]> {
  const notificationIds = batch.filter((b) => b.kind === "notification").map((b) => b.ref);
  const messageIds = batch.filter((b) => b.kind === "message").map((b) => Number(b.ref)).filter(Number.isSafeInteger);
  const [n, m, app, { data: notifications }, { data: messages }] = await Promise.all([
    getTranslations({ locale: LOCALE, namespace: "notifications" }),
    getTranslations({ locale: LOCALE, namespace: "messages" }),
    getTranslations({ locale: LOCALE, namespace: "common" }),
    notificationIds.length ? service.from("notifications").select("id, type, payload").in("id", notificationIds) : Promise.resolve({ data: [] }),
    messageIds.length
      ? service.from("messages").select("id, conversation_id, sender_id, body, image_path, voice_path, video_path, location_lat, deleted_at").in("id", messageIds)
      : Promise.resolve({ data: [] }),
  ]);
  const senderIds = [...new Set((messages ?? []).map((x) => x.sender_id).filter((s): s is string => Boolean(s)))];
  const conversationIds = [...new Set((messages ?? []).map((x) => x.conversation_id))];
  const [{ data: senders }, { data: conversations }] = await Promise.all([
    senderIds.length ? service.from("profiles").select("id, display_name").in("id", senderIds) : Promise.resolve({ data: [] }),
    conversationIds.length ? service.from("conversations").select("*").in("id", conversationIds) : Promise.resolve({ data: [] }),
  ]);
  const names = new Map((senders ?? []).map((s) => [s.id, s.display_name]));
  const groups = new Map(
    (conversations ?? []).flatMap((c) => {
      const title = (c as { kind: string; title?: string | null }).kind === "group" ? (c as { title?: string | null }).title : null;
      return title ? [[c.id, title] as const] : [];
    }),
  );
  const byNotification = new Map((notifications ?? []).map((x) => [x.id, x]));
  const byMessage = new Map((messages ?? []).map((x) => [String(x.id), x]));
  const appName = app.has("appName") ? app("appName") : "الملعب";
  const fmt = (iso: string) => formatDateTime(iso, LOCALE, "Asia/Baghdad");

  return batch.map((item): PushMessage | null => {
    if (item.kind === "call" || item.kind === "call_end") return null;
    if (item.kind === "notification") {
      const row = byNotification.get(item.ref);
      if (!row) return null;
      const payload = (row.payload ?? {}) as Record<string, unknown>;
      // From the admins, to everyone (0062): their own title, text and picture.
      if (row.type === "broadcast") {
        const text = (k: string) => (typeof payload[k] === "string" ? (payload[k] as string) : "");
        return {
          title: text("title") || appName,
          body: text("body"),
          href: notificationHref(row.type, payload),
          tag: `broadcast:${text("broadcast_id")}`,
          image: publicStorageUrl("broadcasts", text("image") || null) ?? undefined,
        };
      }
      const key = n.has(row.type) ? row.type : "generic";
      return { title: appName, body: n(key, notificationArgs(payload, fmt)), href: notificationHref(row.type, payload), tag: row.type };
    }
    const msg = byMessage.get(item.ref);
    if (!msg || msg.deleted_at) return null;
    const sender = (msg.sender_id && names.get(msg.sender_id)) || appName;
    const group = groups.get(msg.conversation_id);
    const body = msg.location_lat != null
      ? `📍 ${m("location")}`
      : msg.voice_path
        ? `🎤 ${m("voice")}`
        : msg.video_path
          ? `🎥 ${msg.body || m("video")}`
          : msg.image_path && !msg.body
            ? `📷 ${m("photo")}`
            : msg.body;
    return {
      title: group ? `${sender} · ${group}` : sender,
      body: body.length > 180 ? `${body.slice(0, 177)}…` : body,
      href: `/messages/${msg.conversation_id}`,
      tag: `c:${msg.conversation_id}`,
    };
  });
}
