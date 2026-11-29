import { after, NextResponse, type NextRequest } from "next/server";
import { appFailure } from "@/lib/app-api";
import { appMember } from "@/lib/supabase/app-token";
import { deliverWhatsapp } from "@/lib/whatsapp-outbox";
import { promoStatus, startCampaign, stopCampaign } from "@/server/promo-core";

export const dynamic = "force-dynamic";

/**
 * The phone app's promotions page (admins only; server/promo-core.ts, shared
 * with the site's): `op` = status, start (with an optional picture) or stop.
 * A form, as a picture may come with it.
 */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const op = form.get("op");
  if (op === "status") {
    const res = await promoStatus(member.supabase);
    return res.ok ? NextResponse.json({ ok: true, canSend: res.canSend, bot: res.bot }) : NextResponse.json({ error: res.code }, { status: 403 });
  }
  if (op === "stop") {
    const res = await stopCampaign(member.supabase, form.get("campaign_id"));
    return res.ok ? NextResponse.json({ ok: true, message: res.message }) : NextResponse.json({ error: res.code }, { status: 400 });
  }
  if (op === "start") {
    const image = form.get("image");
    const res = await startCampaign(
      member.supabase,
      { body: form.get("body"), city_id: form.get("city_id"), venue_id: form.get("venue_id"), link: form.get("link") },
      image instanceof File ? image : null,
    );
    if (!res.ok) return appFailure(res);
    after(() => deliverWhatsapp().then(() => undefined));
    return NextResponse.json({ ok: true, message: res.message, recipients: res.recipients });
  }
  return NextResponse.json({ error: "invalid" }, { status: 400 });
}
