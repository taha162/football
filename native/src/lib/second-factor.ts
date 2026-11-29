import { SITE_URL } from "./config";
import { supabase } from "./supabase";

export type SecondFactorStep = "start" | "confirm" | "verify" | "off";

/**
 * Two-step verification through the site (/api/app/second-factor), so wrong
 * codes count toward the same limits as on the site. A code that passes
 * changes the session: the new one is kept here.
 */
export async function secondFactor<T = unknown>(step: SecondFactorStep, payload: { code?: string; factorId?: string } = {}): Promise<{ data?: T; error?: string; field?: { name: string; error: string } | null }> {
  const client = supabase();
  const { data } = await client.auth.getSession();
  if (!data.session) return { error: "not_authenticated" };
  try {
    const res = await fetch(`${SITE_URL}/api/app/second-factor`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify({ step, ...payload, accessToken: data.session.access_token, refreshToken: data.session.refresh_token }),
    });
    const json = (await res.json()) as { ok?: boolean; error?: string; field?: { name: string; error: string } | null; data?: T; session?: { accessToken: string; refreshToken: string } | null };
    if (!json.ok) return { error: json.error ?? "generic", field: json.field };
    if (json.session) await client.auth.setSession({ access_token: json.session.accessToken, refresh_token: json.session.refreshToken });
    return { data: json.data };
  } catch {
    return { error: "network" };
  }
}

/** Whether the member has an authenticator app confirmed. */
export async function hasSecondFactor(): Promise<boolean> {
  const { data } = await supabase().auth.mfa.listFactors();
  return Boolean(data?.totp?.some((f) => f.status === "verified"));
}
