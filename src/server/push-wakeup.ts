import "server-only";
import { timingSafeEqual } from "node:crypto";
import { publicEnv } from "@/lib/env";
import { logger } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The database wakes the site itself when something waits for a phone
 * (migration 0062): it makes its own token, the production site registers
 * its address with it and learns the token, and every wake-up of /api/push
 * carries it. No secret is copied by hand. A preview deployment never
 * registers, so the database keeps waking production.
 */

const TOKEN_TTL_MS = 10 * 60_000;
let cached: { token: string; at: number } | null = null;
let registered: Promise<void> | null = null;

/** /api/push of the production site, or null elsewhere (previews, local). */
export function wakeupEndpoint(): string | null {
  if (process.env.VERCEL_ENV !== "production") return null;
  const url = `${publicEnv.siteUrl}/api/push`;
  return /^https:\/\/[A-Za-z0-9.-]+(:\d+)?\/api\/push$/.test(url) ? url : null;
}

/** Tells the database where to wake this site, once per server instance. Never throws. */
export function registerPushWakeup(): Promise<void> {
  registered ??= (async () => {
    const endpoint = wakeupEndpoint();
    const service = createAdminClient();
    if (!endpoint || !service) return;
    const { data, error } = await service.rpc("push_wakeup_register", { p_endpoint: endpoint });
    if (error) {
      // Before migration 0062 the function is missing: the Vault secrets or the scheduled job wake it instead.
      if (error.code !== "PGRST202") logger.warn("push_wakeup_register_failed", { code: error.code });
      registered = null;
      return;
    }
    if (typeof data === "string") cached = { token: data, at: Date.now() };
  })().catch(() => {
    registered = null;
  });
  return registered;
}

async function wakeupToken(): Promise<string | null> {
  if (cached && Date.now() - cached.at < TOKEN_TTL_MS) return cached.token;
  const service = createAdminClient();
  if (!service) return null;
  const { data, error } = await service.rpc("push_wakeup_token");
  if (error || typeof data !== "string") return null;
  cached = { token: data, at: Date.now() };
  return data;
}

/** A wake-up from the database: `X-Push-Token` is the database's own token. */
export async function hasWakeupToken(request: Request): Promise<boolean> {
  const given = request.headers.get("x-push-token") ?? "";
  if (!/^[0-9a-f]{64}$/.test(given)) return false;
  const expected = await wakeupToken().catch(() => null);
  if (!expected) return false;
  const a = Buffer.from(given);
  const b = Buffer.from(expected);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** More waits than one round sent (a notification to everyone): the database wakes the site again. */
export async function wakeAgain(): Promise<void> {
  const service = createAdminClient();
  if (!service) return;
  const { error } = await service.rpc("push_wake_again");
  if (error && error.code !== "PGRST202") logger.warn("push_wake_again_failed", { code: error.code });
}
