import { NextResponse, type NextRequest } from "next/server";
import { uuid } from "@/lib/actions";
import { appMember } from "@/lib/supabase/app-token";
import { removeGroupPhoto, setGroupPhoto } from "@/server/group-photo";

export const dynamic = "force-dynamic";

/** The phone app: a group's new photo, or none (remove=1), by one of its admins (server/group-photo.ts). */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const group = uuid.safeParse(form?.get("conversation_id"));
  // «إزالة الصورة»: no file, the old one removed.
  if (group.success && form?.get("remove") === "1") {
    const removed = await removeGroupPhoto(member.supabase, group.data);
    return removed.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: removed.code }, { status: 400 });
  }
  const file = form?.get("photo");
  if (!group.success || !(file instanceof File) || file.size === 0) return NextResponse.json({ error: "file_missing" }, { status: 400 });
  const result = await setGroupPhoto(member.supabase, group.data, file);
  return result.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: result.code }, { status: 400 });
}
