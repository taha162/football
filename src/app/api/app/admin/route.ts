import { NextResponse, type NextRequest } from "next/server";
import { appFailure, body } from "@/lib/app-api";
import { appMember } from "@/lib/supabase/app-token";
import { ADMIN_OPS } from "@/server/admin-core";

export const dynamic = "force-dynamic";

/**
 * The phone app's admin and moderator actions (server/admin-core.ts, shared
 * with the site's admin pages): `op` names one, the rest is its input. The
 * database authorizes each, as on the site; refusals are logged the same way.
 */
export async function POST(request: NextRequest) {
  const member = await appMember(request);
  if (!member) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const input = await body(request);
  // Only the operations listed there (never a name the object inherits, such as "constructor").
  const name = String(input.op ?? "");
  if (!Object.hasOwn(ADMIN_OPS, name)) return NextResponse.json({ error: "invalid" }, { status: 400 });
  const op = ADMIN_OPS[name as keyof typeof ADMIN_OPS];
  const result = await op(member.supabase, input);
  return result.ok ? NextResponse.json({ ok: true, message: result.message }) : appFailure(result);
}
