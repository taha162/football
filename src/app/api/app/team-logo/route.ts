import { NextResponse, type NextRequest } from "next/server";
import { uuid } from "@/lib/actions";
import { appMember } from "@/lib/supabase/app-token";
import { uploadTeamLogo } from "@/server/team-logo";

export const dynamic = "force-dynamic";

/** The phone app: a team's new logo (the same checks as the site's, server/team-logo.ts). */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const form = await request.formData().catch(() => null);
  const team = uuid.safeParse(form?.get("team_id"));
  const file = form?.get("logo");
  if (!team.success || !(file instanceof File)) return NextResponse.json({ error: "file_missing" }, { status: 400 });
  const result = await uploadTeamLogo(member.supabase, team.data, file);
  return result.ok ? NextResponse.json({ ok: true, path: result.path }) : NextResponse.json({ error: result.code }, { status: 400 });
}
