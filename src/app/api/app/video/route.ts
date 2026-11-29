import { after, NextResponse, type NextRequest } from "next/server";
import { appFailure } from "@/lib/app-api";
import { appMember } from "@/lib/supabase/app-token";
import { drainPush, pushEnabled } from "@/server/push";
import { beginVideoUpload, sendVideoMessage } from "@/server/video-core";

export const dynamic = "force-dynamic";

/**
 * The phone app sends a video in two steps, as the site does
 * (server/video-core.ts): `op=start` gives a one-time link to upload the file
 * straight to storage; `op=send` checks the uploaded file and makes it a
 * message, with its still. A form, as the still comes with the second step.
 */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  if (!form) return NextResponse.json({ error: "invalid" }, { status: 400 });
  if (form.get("op") === "start") {
    const res = await beginVideoUpload(member.supabase, form.get("conversation_id"), { type: form.get("type"), size: Number(form.get("size")) });
    return res.ok ? NextResponse.json({ ok: true, path: res.path, url: res.url }) : NextResponse.json({ error: res.error }, { status: 400 });
  }
  if (form.get("op") === "send") {
    const poster = form.get("poster");
    const res = await sendVideoMessage(
      member.supabase,
      { conversation_id: form.get("conversation_id"), video_path: form.get("video_path"), body: form.get("body") ?? "", video_seconds: form.get("video_seconds") },
      poster instanceof File && poster.size > 0 ? poster : null,
    );
    if (!res.ok) return appFailure(res);
    if (pushEnabled()) after(() => drainPush().then(() => undefined));
    return NextResponse.json({ ok: true, id: res.id });
  }
  return NextResponse.json({ error: "invalid" }, { status: 400 });
}
