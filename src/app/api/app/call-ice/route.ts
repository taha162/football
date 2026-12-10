import { after, NextResponse, type NextRequest } from "next/server";
import { body } from "@/lib/app-api";
import { appMember } from "@/lib/supabase/app-token";
import { iceServersFor } from "@/server/call-ice";
import { drainPush, pushEnabled } from "@/server/push";

export const dynamic = "force-dynamic";

/** The phone app's connection servers for a call (server/call-ice.ts, as the site's). */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const b = await body(request);
  // The caller asks right after starting the call: ring the other phone now,
  // even when the app there is closed (the push queue, migration 0054).
  if (pushEnabled()) after(() => drainPush().then(() => undefined));
  return NextResponse.json({ ok: true, servers: await iceServersFor(member.supabase, b.call_id) });
}
