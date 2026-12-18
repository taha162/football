import { NextResponse, type NextRequest } from "next/server";
import { hasCronSecret } from "@/lib/cron-auth";
import { logger } from "@/lib/log";
import { API_LIMITS, hit, limitAddress, spent, tooManyRequests } from "@/lib/rate-limit";
import { drainPush } from "@/server/push";
import { hasWakeupToken } from "@/server/push-wakeup";

export const dynamic = "force-dynamic";
// A notification to everyone sends for up to 45 seconds a round.
export const maxDuration = 60;

/**
 * The database's wake-up (private.kick_push): something waits in the push
 * queue, send it now. Carries the database's own token (`X-Push-Token`,
 * migration 0062), or `Authorization: Bearer $CRON_SECRET` where the Vault
 * secrets of 0051 are set.
 */
export async function POST(request: NextRequest) {
  const address = limitAddress(request.headers);
  const blocked = spent(API_LIMITS.badSecret, address);
  if (!blocked.ok) return tooManyRequests(blocked.retryAfter);
  if (!hasCronSecret(request) && !(await hasWakeupToken(request))) {
    hit(API_LIMITS.badSecret, address);
    logger.warn("push_unauthorized", { withHeader: request.headers.has("authorization"), withToken: request.headers.has("x-push-token") });
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }
  const result = await drainPush({ budgetMs: 45_000 });
  return NextResponse.json({ ok: true, ...result });
}
