import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { logger } from "@/lib/log";
import { API_LIMITS, hit, limitAddress, spent, tooManyRequests } from "@/lib/rate-limit";
import { createAdminClient } from "@/lib/supabase/admin";
import { bearerMatches, whatsappConfig } from "@/lib/whatsapp";

export const dynamic = "force-dynamic";

/** What the database accepts (…0060), below Vercel's 4.5 MB request limit. */
const MAX_STATE = 4_000_000;
const State = z.object({ data: z.string().min(1).max(MAX_STATE).regex(/^[A-Za-z0-9+/]+={0,2}$/) });

/**
 * The WhatsApp bot's link to the number, kept here for hosts that wipe its
 * disk at every restart (whatsapp-bot/src/state-backup.mjs). The bot encrypts
 * it before sending, so the site only ever holds ciphertext. Only requests
 * with `Authorization: Bearer WHATSAPP_BOT_SECRET` are served; wrong secrets
 * are limited per address, as on the webhook.
 */
function refused(request: NextRequest) {
  const cfg = whatsappConfig();
  const address = limitAddress(request.headers);
  const blocked = spent(API_LIMITS.badSecret, address);
  if (!blocked.ok) return tooManyRequests(blocked.retryAfter);
  if (!cfg.enabled || !bearerMatches(request.headers.get("authorization"), cfg.secret)) {
    hit(API_LIMITS.badSecret, address);
    if (cfg.enabled) logger.warn("whatsapp_state_rejected", { withHeader: request.headers.has("authorization") });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  return null;
}

/** The saved copy, or 204 when there is none yet. */
export async function GET(request: NextRequest) {
  const no = refused(request);
  if (no) return no;
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const { data, error } = await admin.rpc("wa_bot_state_get");
  if (error) {
    logger.error("whatsapp_state_read_failed", { code: error.code });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  const row = (Array.isArray(data) ? data[0] : data) as { data?: string; updated_at?: string } | null | undefined;
  if (!row?.data) return new NextResponse(null, { status: 204, headers: { "cache-control": "no-store" } });
  return NextResponse.json({ data: row.data, at: row.updated_at ?? null }, { headers: { "cache-control": "no-store" } });
}

/** Replaces the saved copy. */
export async function PUT(request: NextRequest) {
  const no = refused(request);
  if (no) return no;
  let body: unknown;
  try {
    const text = await request.text();
    if (text.length > MAX_STATE + 100) return NextResponse.json({ error: "too_large" }, { status: 413 });
    body = JSON.parse(text);
  } catch {
    return NextResponse.json({ error: "bad_request" }, { status: 400 });
  }
  const parsed = State.safeParse(body);
  if (!parsed.success) return NextResponse.json({ error: "invalid_body" }, { status: 400 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error: "unavailable" }, { status: 503 });
  const { data, error } = await admin.rpc("wa_bot_state_put", { p_data: parsed.data.data });
  if (error) {
    logger.error("whatsapp_state_save_failed", { code: error.code });
    return NextResponse.json({ error: "failed" }, { status: 500 });
  }
  return NextResponse.json({ ok: true, at: data ?? null });
}
