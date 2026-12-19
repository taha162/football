import "server-only";
import { createHmac } from "node:crypto";
import { headers } from "next/headers";
import { maskAccount } from "@/lib/account-mask";
import { clientIp } from "@/lib/client-ip";
import { logger } from "@/lib/log";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * Limits on sign-in, sign-up, password resets and e-mail codes, per device
 * (IP address) and per account. The site calls Supabase Auth from its server,
 * so Supabase sees the server's address for everyone; these limits are kept
 * in the database instead (public.auth_throttle, migration 0021), and admins
 * can change each one under Administration > Settings.
 */
const LIMITS = {
  signinDevice: { setting: "auth.signin_failures_per_device", default: 50, window: 15 * 60 },
  // Five wrong passwords on one account from one device: that device waits out the 15 minutes, and admins are alerted.
  // The owner, on their own device, can still sign in: a stranger who knows the address can't lock them out.
  signinAccountDevice: { setting: "auth.signin_failures_per_account_device", default: 5, window: 15 * 60 },
  // Guesses spread over many devices: past 30 on one account, every device waits, and admins are alerted.
  signinAccount: { setting: "auth.signin_failures_per_account", default: 30, window: 15 * 60 },
  signupDevice: { setting: "auth.signups_per_device", default: 20, window: 60 * 60 },
  resetDevice: { setting: "auth.resets_per_device", default: 10, window: 60 * 60 },
  resetAccount: { setting: "auth.resets_per_account", default: 5, window: 60 * 60 },
  codeAccount: { setting: "auth.code_failures_per_account", default: 5, window: 15 * 60 },
  resendAccount: { setting: "auth.code_resends_per_account", default: 5, window: 60 * 60 },
} as const;

export type LimitName = keyof typeof LIMITS;
export type Bucket = { key: string; setting: string; default: number; window: number };

/** The visitor's address as the host saw it (Vercel sets these headers itself; a visitor can't). */
async function visitorAddress(): Promise<string | null> {
  const ip = clientIp(await headers());
  // The same machine (development and tests) isn't limited by address; accounts still are.
  if (!ip || ip === "127.0.0.1" || ip === "::1" || ip === "::ffff:127.0.0.1") return null;
  return ip;
}

/** A keyed hash: the database never holds the address or the e-mail itself. */
function hashed(name: LimitName, value: string): string {
  const secret = process.env.SUPABASE_SERVICE_ROLE_KEY ?? "";
  return `${name}:${createHmac("sha256", secret).update(value.trim().toLowerCase()).digest("base64url")}`;
}

/** The limits for this request: per device (when the address is known) and per account. */
export async function buckets(device: LimitName[], accounts: Array<[LimitName, string]> = []): Promise<Bucket[]> {
  const ip = device.length ? await visitorAddress() : null;
  const list: Array<[LimitName, string]> = [...(ip ? device.map((name) => [name, ip] as [LimitName, string]) : []), ...accounts];
  return list.map(([name, value]) => ({ key: hashed(name, value), ...LIMITS[name] }));
}

/**
 * The limits on trying an account's password: per device, per account on this
 * device, and per account overall (sign-in, and the password asked again
 * before deleting the account or changing its e-mail).
 */
export async function passwordBuckets(account: string): Promise<Bucket[]> {
  const ip = await visitorAddress();
  // Without an address (the same machine: development and tests), the account and "this device" are one.
  const onThisDevice = `${account.trim().toLowerCase()}\n${ip ?? "same-machine"}`;
  return buckets(["signinDevice"], [
    ["signinAccountDevice", onThisDevice],
    ["signinAccount", account],
  ]);
}

/**
 * A short tag for an account in the logs: the same account always gets the
 * same tag, so repeated failures can be told apart, but the e-mail or number
 * can't be read back from it.
 */
export function accountTag(value: string): string {
  return hashed("signinAccount", value).split(":")[1].slice(0, 12);
}

type Admin = NonNullable<ReturnType<typeof createAdminClient>>;

/**
 * Repeated wrong passwords or codes: recorded in the audit log, and every admin
 * is alerted in the site's notifications, at most once an hour for the same
 * account (public.security_event, migration 0032). Sign-ups, resets and
 * resends past their limits are only logged.
 */
async function alertAdmins(admin: Admin, list: Bucket[], account?: string) {
  const settings = list.map((b) => b.setting);
  const action = settings.includes(LIMITS.codeAccount.setting)
    ? "code_blocked"
    : settings.some((s) => s.startsWith("auth.signin_"))
      ? "sign_in_blocked"
      : null;
  if (!action) return;
  const key = (list.find((b) => b.setting.endsWith("_per_account")) ?? list[0]).key;
  const { data, error } = await admin.rpc("security_event", {
    p_action: action,
    p_details: { account: account ? maskAccount(account) : "", limits: settings },
    p_alert_key: key,
  });
  // Before migration 0032 there is no such function: the line above is the only trace.
  if (error) logger.warn("security_alert_failed", { code: error.code });
  else if (data) logger.warn("security_alert", { kind: action });
}

async function ask(list: Bucket[], record: boolean, account?: string): Promise<boolean> {
  if (list.length === 0) return true;
  const admin = createAdminClient();
  if (!admin) return true;
  const { data, error } = await admin.rpc("auth_throttle", { p_buckets: list, p_record: record });
  if (error) {
    // A database without the update (0021) or briefly out of reach: let people in rather than lock everyone out.
    logger.warn("auth_throttle_unavailable", { message: error.message });
    return true;
  }
  if (data === false) {
    // Repeated wrong passwords, codes or sign-ups: logged with the limits' names only (no address, no account).
    logger.warn("auth_limit_reached", { limits: list.map((b) => b.setting) });
    await alertAdmins(admin, list, account);
    return false;
  }
  return true;
}

/**
 * Whether the attempt may go ahead, without counting it (to count failures
 * only, with `count`). `account`: the e-mail or number tried, for the admins'
 * alert (masked there, never logged).
 */
export const allowed = (list: Bucket[], account?: string) => ask(list, false, account);

/** Counts the attempt; false when a limit had already been reached (and nothing was counted). */
export const count = (list: Bucket[], account?: string) => ask(list, true, account);

/** Counts a failed attempt; when that one uses up a limit, admins are alerted now, not only at the next try. */
export async function countFailure(list: Bucket[], account?: string): Promise<void> {
  if (await count(list, account)) await allowed(list, account);
}
