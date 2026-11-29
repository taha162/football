import { NextResponse, type NextRequest } from "next/server";
import { appFailure, appSession, body } from "@/lib/app-api";
import { appSignInClient } from "@/lib/supabase/app-token";
import { confirmSecondFactor, startSecondFactor, turnOffSecondFactor, verifySecondFactor } from "@/server/mfa-core";

export const dynamic = "force-dynamic";

/**
 * The phone app's two-step verification (server/mfa-core.ts, shared with the
 * site): `step` is start (a new secret), confirm (its first code), verify (the
 * code after the password) or off (with a current code). The member's session
 * comes with it; a code that passes changes the session, so the new one goes
 * back to the app.
 */
export async function POST(request: NextRequest) {
  const b = await body(request);
  const client = appSignInClient();
  const { error } = await client.auth.setSession({ access_token: String(b.accessToken ?? ""), refresh_token: String(b.refreshToken ?? "") });
  if (error) return NextResponse.json({ error: "not_authenticated" }, { status: 401 });
  const step = String(b.step ?? "");
  const result =
    step === "start"
      ? await startSecondFactor(client)
      : step === "confirm"
        ? await confirmSecondFactor(client, b.factorId, b.code)
        : step === "verify"
          ? await verifySecondFactor(client, b.code)
          : step === "off"
            ? await turnOffSecondFactor(client, b.code)
            : ({ ok: false, code: "invalid" } as const);
  if (!result.ok) return appFailure(result);
  return NextResponse.json({ ok: true, message: result.message ?? null, data: result.data ?? null, session: await appSession(client) });
}
