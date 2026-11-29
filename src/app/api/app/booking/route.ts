import { after, NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { dbErrorCode, uuid } from "@/lib/actions";
import { appFailure, body } from "@/lib/app-api";
import { logger } from "@/lib/log";
import { appMember } from "@/lib/supabase/app-token";
import { deliverWhatsapp } from "@/lib/whatsapp-outbox";

export const dynamic = "force-dynamic";

const local = z.string().regex(/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
const op = z.discriminatedUnion("op", [
  z.object({ op: z.literal("request"), field_id: uuid, start: local, duration: z.number().int().min(30).max(360), note: z.string().max(500).optional(), match_id: uuid.optional() }),
  z.object({ op: z.literal("decide"), booking_id: uuid, approve: z.boolean(), note: z.string().max(500).optional() }),
  z.object({ op: z.literal("cancel"), booking_id: uuid, reason: z.string().max(500).optional() }),
]);

/**
 * The phone app's booking steps that send WhatsApp messages on the site
 * (server/venues/actions.ts): requesting a booking, a venue deciding one,
 * and cancelling one. The same database functions, as the member whose
 * token comes with it, then the messages go out at once, as on the site,
 * instead of waiting for the daily run.
 */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const parsed = op.safeParse(await body(request));
  if (!parsed.success) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const v = parsed.data;
  const db = member.supabase;
  const { data, error } =
    v.op === "request"
      ? await db.rpc("request_booking", { p_field_id: v.field_id, p_start_local: v.start, p_duration_minutes: v.duration, p_note: v.note, p_match_id: v.match_id })
      : v.op === "decide"
        ? await db.rpc("decide_booking", { p_booking_id: v.booking_id, p_approve: v.approve, p_note: v.note })
        : await db.rpc("cancel_booking", { p_booking_id: v.booking_id, p_reason: v.reason });
  if (error) return appFailure({ code: dbErrorCode(error, v.op === "request" ? "request_booking" : v.op === "decide" ? "decide_booking" : "cancel_booking") });
  if (v.op !== "decide" || v.approve) {
    after(() =>
      deliverWhatsapp().then(
        () => undefined,
        (e: unknown) => logger.error("whatsapp_outbox_failed", { step: "after_app_booking", message: e instanceof Error ? e.message : "unknown" }),
      ),
    );
  }
  return NextResponse.json({ ok: true, data: data ?? null });
}
