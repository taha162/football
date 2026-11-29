"use server";

import { createClient } from "@/lib/supabase/server";
import { iceServersFor } from "@/server/call-ice";
import type { IceServer } from "@/lib/turn";

/**
 * Connection servers for a call the signed-in user is on (ringing or active).
 * TURN credentials are only handed out for such a call; anything else gets
 * the free STUN servers alone (server/call-ice.ts, shared with the app).
 */
export async function callIceServersAction(callId: string): Promise<IceServer[]> {
  return iceServersFor(await createClient(), callId);
}
