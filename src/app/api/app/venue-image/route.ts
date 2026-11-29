import { NextResponse, type NextRequest } from "next/server";
import { uuid } from "@/lib/actions";
import { appMember } from "@/lib/supabase/app-token";
import { removeVenueImage, uploadVenueImage } from "@/server/venue-image";

export const dynamic = "force-dynamic";

/** The phone app: a venue's photo added (or made its cover, as_cover=1), or one removed (image_id); server/venue-image.ts. */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const image = uuid.safeParse(form?.get("image_id"));
  if (image.success) {
    const removed = await removeVenueImage(member.supabase, image.data);
    return removed.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: removed.code }, { status: 400 });
  }
  const venue = uuid.safeParse(form?.get("venue_id"));
  const file = form?.get("image");
  if (!venue.success || !(file instanceof File)) return NextResponse.json({ error: "file_missing" }, { status: 400 });
  const result = await uploadVenueImage(member.supabase, venue.data, file, form?.get("as_cover") === "1");
  return result.ok ? NextResponse.json({ ok: true }) : NextResponse.json({ error: result.code }, { status: 400 });
}
