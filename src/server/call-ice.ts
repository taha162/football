import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { uuid } from "@/lib/actions";
import type { Database } from "@/lib/supabase/types";
import { iceServersForCall, STUN_SERVERS, type IceServer } from "@/lib/turn";

/**
 * Connection servers for a call the member (whose session `supabase` holds)
 * is on, ringing or active: TURN credentials only then; otherwise the free
 * STUN servers alone. Shared by the site and the phone app (/api/app/call-ice).
 */
export async function iceServersFor(supabase: SupabaseClient<Database>, callId: unknown): Promise<IceServer[]> {
  if (!uuid.safeParse(callId).success) return STUN_SERVERS;
  // RLS: only the two people on the call can read it.
  const { data } = await supabase.from("calls").select("status").eq("id", String(callId)).maybeSingle();
  if (!data || (data.status !== "ringing" && data.status !== "active")) return STUN_SERVERS;
  return iceServersForCall();
}
