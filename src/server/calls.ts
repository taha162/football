"use server";

import { after } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { drainPush, pushEnabled } from "@/server/push";
import { iceServersFor } from "@/server/call-ice";
import type { IceServer } from "@/lib/turn";

/**
 * Connection servers for a call the signed-in user is on (ringing or active).
 * TURN credentials are only handed out for such a call; anything else gets
 * the free STUN servers alone (server/call-ice.ts, shared with the app).
 */
export async function callIceServersAction(callId: string): Promise<IceServer[]> {
  // A call started on the site rings the other person's phone at once.
  if (pushEnabled()) after(() => drainPush().then(() => undefined));
  return iceServersFor(await createClient(), callId);
}
