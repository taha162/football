import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { z } from "zod";
import { dbErrorCode, uuid, zodFieldErrors } from "@/lib/actions";
import { logger } from "@/lib/log";
import { inspectImage, randomFileName, UPLOAD_CACHE_SECONDS } from "@/lib/storage";
import { createAdminClient } from "@/lib/supabase/admin";
import type { Database, Json } from "@/lib/supabase/types";
import { bot, whatsappConfig } from "@/lib/whatsapp";

/**
 * Promotional WhatsApp campaigns (admins only), shared by the site
 * (server/whatsapp.ts) and the phone app (/api/app/promotion). The database
 * checks the admin role again and audits each campaign; `supabase` holds the
 * member's session and `input` is untrusted.
 */

type Db = SupabaseClient<Database>;
export type PromoOutcome =
  | { ok: true; message: string; recipients?: number }
  | { ok: false; code: string; fields?: Record<string, string> };

async function adminId(supabase: Db): Promise<string | null> {
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return null;
  const { data } = await supabase.from("user_roles").select("role").eq("user_id", auth.user.id).eq("role", "admin").maybeSingle();
  return data ? auth.user.id : null;
}

async function refused(supabase: Db, action: string, code: string) {
  if (code === "forbidden" || code === "not_authenticated" || code === "mfa_required") {
    const { data } = await supabase.auth.getUser();
    logger.warn("admin_action_refused", { action, code, by: data.user?.id ?? null });
  }
}

const text = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);

/** Starts a campaign to everyone who opted in (or one city's), with an optional picture, place and link. */
export async function startCampaign(supabase: Db, input: Record<string, unknown>, image: File | null): Promise<PromoOutcome> {
  if (!whatsappConfig().canSend) return { ok: false, code: "whatsapp_not_configured" };
  const parsed = z
    .object({
      body: z.string().trim().min(5, "too_short").max(1000, "too_long"),
      city_id: uuid.optional(),
      // A place: one of the venues, by its coordinates.
      venue_id: uuid.optional(),
      link: z
        .string()
        .trim()
        .max(500, "too_long")
        .refine((v) => /^https:\/\/[^\s]+$/.test(v), "invalid_link")
        .optional(),
    })
    .safeParse({ body: input.body, city_id: text(input.city_id), venue_id: text(input.venue_id), link: text(input.link) });
  if (!parsed.success) return { ok: false, code: "validation", fields: zodFieldErrors(parsed.error) };
  if (!(await adminId(supabase))) {
    await refused(supabase, "admin_start_promo_campaign", "forbidden");
    return { ok: false, code: "forbidden" };
  }

  // The picture, if any: a JPG or PNG (WhatsApp shows those as photos), under a new name.
  // Storage lets only admins write to promo-images; the database checks it is there.
  let imagePath: string | null = null;
  if (image && image.size > 0) {
    const img = await inspectImage(image);
    if (!img.ok) return { ok: false, code: "validation", fields: { image: img.error } };
    if (img.ext !== "jpg" && img.ext !== "png") return { ok: false, code: "validation", fields: { image: "promo_image_type" } };
    imagePath = randomFileName(img.ext);
    const { error: upError } = await supabase.storage
      .from("promo-images")
      .upload(imagePath, img.bytes, { cacheControl: UPLOAD_CACHE_SECONDS, contentType: img.mime, upsert: false });
    if (upError) {
      logger.warn("promo_image_upload_failed", { message: upError.message.slice(0, 120) });
      return { ok: false, code: "upload_failed" };
    }
  }
  const forget = async () => {
    if (imagePath) await supabase.storage.from("promo-images").remove([imagePath]);
  };

  const { data, error } = await supabase.rpc("admin_start_promo_campaign", {
    p_body: parsed.data.body,
    p_city_id: parsed.data.city_id as string,
    ...(imagePath ? { p_image_path: imagePath } : {}),
    ...(parsed.data.venue_id ? { p_venue_id: parsed.data.venue_id } : {}),
    ...(parsed.data.link ? { p_link_url: parsed.data.link } : {}),
  });
  if (error) {
    await forget();
    // A database without 0031 knows no picture, place or link.
    if (error.code === "PGRST202") return { ok: false, code: "promo_media_unavailable" };
    const code = dbErrorCode(error, "admin_start_promo_campaign");
    await refused(supabase, "admin_start_promo_campaign", code);
    return { ok: false, code };
  }
  const started = data as { campaign_id: string; recipients: number };
  logger.info("whatsapp_campaign_started", { campaign: started.campaign_id, recipients: started.recipients });
  return { ok: true, message: "campaign_started", recipients: started.recipients };
}

/** Stops a campaign: what waits in the site is skipped; the bot drops what it still holds. */
export async function stopCampaign(supabase: Db, campaignId: unknown): Promise<PromoOutcome> {
  const id = uuid.safeParse(campaignId);
  if (!id.success) return { ok: false, code: "invalid" };
  const { data, error } = await supabase.rpc("admin_stop_promo_campaign", { p_campaign_id: id.data });
  if (error) {
    const code = dbErrorCode(error, "admin_stop_promo_campaign");
    await refused(supabase, "admin_stop_promo_campaign", code);
    return { ok: false, code };
  }
  const inFlight = ((data as { in_flight?: string[] } | null)?.in_flight ?? []).filter((x) => typeof x === "string");
  if (inFlight.length > 0) {
    const res = await bot.cancel(inFlight, "campaign_stopped");
    const admin = createAdminClient();
    if (res.ok && admin && res.data.cancelled.length > 0) {
      const results = res.data.cancelled.map((cid) => ({ id: cid, state: "cancelled", error: "campaign_stopped" }));
      const { error: reportError } = await admin.rpc("wa_outbox_delivered", { p_results: results as unknown as Json });
      if (reportError) logger.error("whatsapp_outbox_failed", { step: "cancel", code: reportError.code });
    } else if (!res.ok) {
      // The bot was unreachable: what it already holds may still go out.
      logger.warn("whatsapp_campaign_cancel_failed", { campaign: id.data, reason: res.error });
    }
  }
  logger.info("whatsapp_campaign_stopped", { campaign: id.data });
  return { ok: true, message: "campaign_stopped" };
}

/** Whether promotions can go out, and the bot's state (admins only: it asks the bot). */
export async function promoStatus(supabase: Db): Promise<PromoOutcome & { canSend?: boolean; bot?: string }> {
  if (!(await adminId(supabase))) return { ok: false, code: "forbidden" };
  const cfg = whatsappConfig();
  if (!cfg.canSend) return { ok: true, message: "status", canSend: false, bot: "not_configured" };
  const health = await bot.health();
  return { ok: true, message: "status", canSend: true, bot: health.ok ? (health.data.paused ? "paused" : health.data.linked ? "ready" : "not_linked") : "unreachable" };
}
