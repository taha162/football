import { NextResponse, type NextRequest } from "next/server";
import { appFailure, appSession, body } from "@/lib/app-api";
import { whatsappStep } from "@/lib/app-whatsapp";
import { appSignInClient } from "@/lib/supabase/app-token";
import { confirmEmailChange, resendEmailChange, startEmailChange, startPhoneChange } from "@/server/account-change";

export const dynamic = "force-dynamic";

/**
 * The phone app's settings: changing the account's e-mail or phone number,
 * with the site's checks (server/account-change.ts): the password first, then
 * a code e-mailed to the new address, or sent from the number's WhatsApp (the
 * app's waiting screen, as at sign-up). Which address's code is still needed
 * comes back to the app, which keeps it (the site keeps it in a cookie).
 * Changing the address needs the member's whole session (as two-step does),
 * and the session may change with it: the new one goes back to the app.
 */
export async function POST(request: NextRequest) {
  const b = await body(request);
  const client = appSignInClient();
  const { data, error } = await client.auth.setSession({ access_token: String(b.accessToken ?? ""), refresh_token: String(b.refreshToken ?? "") });
  if (error || !data.user?.email) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const me = { id: data.user.id, email: data.user.email };
  const member = { supabase: client };
  switch (b.op) {
    case "phone_start": {
      const res = await startPhoneChange(me, b.phone, b.current_password);
      return res.ok ? NextResponse.json(await whatsappStep(res.ticket)) : appFailure(res);
    }
    case "email_start": {
      const res = await startEmailChange(member.supabase, me, b.email, b.current_password);
      return res.ok ? NextResponse.json({ ok: true, message: "email_code_sent", session: await appSession(client) }) : appFailure(res);
    }
    case "email_resend": {
      const res = await resendEmailChange(member.supabase, me);
      return res.ok ? NextResponse.json({ ok: true, message: "code_sent", session: await appSession(client) }) : appFailure(res);
    }
    case "email_confirm": {
      const res = await confirmEmailChange(member.supabase, me, b.code, b.left === "current" ? "current" : "new");
      if (!res.ok) return appFailure(res);
      return NextResponse.json({ ...(res.done ? { ok: true, done: true, message: "email_changed" } : { ok: true, done: false, left: res.left, message: "email_code_other" }), session: await appSession(client) });
    }
    default:
      return NextResponse.json({ error: "invalid" }, { status: 400 });
  }
}
