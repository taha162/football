import { supabase } from "./supabase";

/** A match with everything its page shows (the site's getMatch). */
export interface MatchDetail {
  id: string;
  title: string;
  description: string | null;
  rules: string | null;
  status: string;
  starts_at: string;
  ends_at: string;
  format: string;
  match_type: string;
  skill_level: string | null;
  join_policy: string;
  visibility: string;
  total_players: number;
  reserved_spots: number;
  confirmed_count: number;
  waitlist_count: number;
  pending_count: number;
  price_per_player: number;
  total_cost: number | null;
  paying_players: number | null;
  cost_is_estimate: boolean;
  payment_collector: string;
  payment_notes: string | null;
  currency: string;
  leave_deadline_hours: number;
  booking_status: string;
  positions_needed: Record<string, number>;
  location_note: string | null;
  cancelled_reason: string | null;
  is_hidden: boolean;
  hidden_reason: string | null;
  organizer_id: string;
  venue_id: string | null;
  area_id: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  city: { id: string; name_ar: string; timezone: string } | null;
  area: { name_ar: string } | null;
  venue: { id: string; name: string; address: string | null; latitude: number | null; longitude: number | null } | null;
  field: { id: string; name: string } | null;
  organizer: { id: string; display_name: string; avatar_path: string | null } | null;
  team: { id: string; name: string } | null;
  home_team: { id: string; name: string } | null;
  away_team: { id: string; name: string } | null;
  result: { home_score: number; away_score: number; status: "reported" | "confirmed" | "disputed"; reported_side: "home" | "away" | null; dispute_reason: string | null }[] | { home_score: number; away_score: number; status: "reported" | "confirmed" | "disputed"; reported_side: "home" | "away" | null; dispute_reason: string | null } | null;
}

export interface RosterRow {
  id: string;
  user_id: string;
  status: string;
  position: string | null;
  team_side: string | null;
  attendance: string | null;
  payment_status: string;
  late_withdrawal: boolean;
  promoted_from_waitlist: boolean;
  profile: { id: string; display_name: string; avatar_path: string | null; skill_level: string | null } | null;
}

export interface WaitRow {
  id: string;
  user_id: string;
  profile: { display_name: string; avatar_path: string | null } | null;
}

export interface InviteRow {
  id: string;
  invitee: { id: string; display_name: string; avatar_path: string | null } | null;
}

export interface MatchEvent {
  user_id: string;
  event_type: string;
  profile: { id: string; display_name: string } | null;
}

export interface MyState {
  participant: { id: string; status: string; position: string | null } | null;
  waitlistPosition: number | null;
  invitationId: string | null;
}

export interface MatchPage {
  match: MatchDetail;
  isOrganizer: boolean;
  mySide: "home" | "away" | null;
  roster: RosterRow[];
  waitlist: WaitRow[];
  invitations: InviteRow[];
  events: MatchEvent[];
  mine: MyState;
  conversationId: string | null;
  reviewed: boolean;
}

const DETAIL =
  "*, city:cities(id, timezone, name_ar), area:areas(name_ar), venue:venues(id, name, address, latitude, longitude), field:venue_fields(id, name), organizer:profiles!matches_organizer_id_fkey(id, display_name, avatar_path), team:teams!matches_team_id_fkey(id, name), home_team:teams!matches_home_team_id_fkey(id, name), away_team:teams!matches_away_team_id_fkey(id, name), result:match_results(*)";

/** Everything the match page needs, as the member is allowed to see it (RLS decides). */
export async function loadMatchPage(id: string, userId: string): Promise<MatchPage | null> {
  const db = supabase();
  const { data } = await db.from("matches").select(DETAIL).eq("id", id).maybeSingle();
  if (!data) return null;
  const match = data as unknown as MatchDetail;

  // Organizer = creator, or (team matches) a manager of either team (checked again in the database).
  let isOrganizer = userId === match.organizer_id;
  let mySide: "home" | "away" | null = null;
  if (match.match_type === "team_vs_team") {
    const teams = [match.home_team_id, match.away_team_id].filter(Boolean) as string[];
    const { data: ms } = await db.from("team_members").select("team_id, role").eq("user_id", userId).in("team_id", teams);
    for (const m of (ms ?? []) as { team_id: string; role: string }[]) {
      if (m.role !== "player") {
        isOrganizer = true;
        mySide = m.team_id === match.home_team_id ? "home" : "away";
      }
    }
  }

  const [roster, waitlist, invitations, events, participant, waiting, invitation, conversation, review] = await Promise.all([
    db.from("match_participants").select("*, profile:profiles!match_participants_user_id_fkey(id, display_name, avatar_path, skill_level)").eq("match_id", id).in("status", ["confirmed", "pending"]).order("joined_at"),
    isOrganizer ? db.from("match_waitlist").select("id, user_id, profile:profiles!match_waitlist_user_id_fkey(display_name, avatar_path)").eq("match_id", id).eq("status", "waiting").order("seq") : Promise.resolve({ data: [] }),
    isOrganizer ? db.from("match_invitations").select("id, invitee:profiles!match_invitations_invitee_id_fkey(id, display_name, avatar_path)").eq("match_id", id).eq("status", "pending") : Promise.resolve({ data: [] }),
    db.from("match_events").select("user_id, event_type, profile:profiles!match_events_user_id_fkey(id, display_name)").eq("match_id", id),
    db.from("match_participants").select("id, status, position").eq("match_id", id).eq("user_id", userId).in("status", ["confirmed", "pending"]).maybeSingle(),
    db.from("match_waitlist").select("id, seq").eq("match_id", id).eq("user_id", userId).eq("status", "waiting").maybeSingle(),
    db.from("match_invitations").select("id").eq("match_id", id).eq("invitee_id", userId).eq("status", "pending").maybeSingle(),
    db.rpc("entity_conversation_id", { p_kind: "match", p_entity_id: id }),
    db.from("reviews").select("subject_user_id", { count: "exact", head: true }).eq("match_id", id).eq("reviewer_id", userId),
  ]);

  let waitlistPosition: number | null = null;
  const w = waiting.data as { id: string; seq: number } | null;
  if (w) {
    const { count } = await db.from("match_waitlist").select("id", { count: "exact", head: true }).eq("match_id", id).eq("status", "waiting").lte("seq", w.seq);
    waitlistPosition = count ?? null;
  }

  return {
    match,
    isOrganizer,
    mySide,
    roster: (roster.data ?? []) as unknown as RosterRow[],
    waitlist: (waitlist.data ?? []) as unknown as WaitRow[],
    invitations: (invitations.data ?? []) as unknown as InviteRow[],
    events: (events.data ?? []) as unknown as MatchEvent[],
    mine: { participant: participant.data as MyState["participant"], waitlistPosition, invitationId: (invitation.data as { id: string } | null)?.id ?? null },
    conversationId: (conversation.data as string | null) ?? null,
    reviewed: (review.count ?? 0) > 0,
  };
}

export const resultOf = (m: MatchDetail) => (Array.isArray(m.result) ? m.result[0] : m.result) ?? null;
export const openSlots = (m: Pick<MatchDetail, "total_players" | "reserved_spots" | "confirmed_count">) => Math.max(0, m.total_players - m.reserved_spots - m.confirmed_count);
export const isJoinableStatus = (s: string) => s === "open" || s === "full" || s === "confirmed";
export const isLateWithdrawal = (startsAt: string, hours: number) => Date.now() > Date.parse(startsAt) - hours * 3_600_000;

/** Every action on the page, as the site's server actions call them (the database checks each). */
export const matchActions = {
  join: (id: string, position: string | null, waitlist: boolean) => supabase().rpc("join_match", { p_match_id: id, p_position: position ?? undefined, p_waitlist_if_full: waitlist }),
  leave: (id: string) => supabase().rpc("leave_match", { p_match_id: id }),
  position: (id: string, position: string) => supabase().rpc("update_my_match_position", { p_match_id: id, p_position: position }),
  lifecycle: (id: string, op: "publish_match" | "confirm_match" | "start_match" | "complete_match" | "cancel_match", reason?: string) =>
    supabase().rpc(op, op === "cancel_match" ? { p_match_id: id, p_reason: reason || undefined } : { p_match_id: id }),
  decide: (participantId: string, approve: boolean) => supabase().rpc("decide_match_participant", { p_participant_id: participantId, p_approve: approve }),
  remove: (participantId: string, reason?: string) => supabase().rpc("remove_match_participant", { p_participant_id: participantId, p_reason: reason || undefined }),
  details: (participantId: string, d: { team_side?: string; payment_status?: string; attendance?: string }) =>
    supabase().rpc("set_participant_details", { p_participant_id: participantId, p_team_side: d.team_side, p_payment_status: d.payment_status, p_attendance: d.attendance }),
  invite: (id: string, userId: string) => supabase().rpc("invite_to_match", { p_match_id: id, p_user_id: userId }),
  revoke: (invitationId: string) => supabase().rpc("revoke_match_invitation", { p_invitation_id: invitationId }),
  answerInvite: (invitationId: string, accept: boolean, position: string | null) => supabase().rpc("respond_match_invitation", { p_invitation_id: invitationId, p_accept: accept, p_position: position ?? undefined }),
  reportResult: (id: string, home: number, away: number) => supabase().rpc("report_match_result", { p_match_id: id, p_home_score: home, p_away_score: away }),
  respondResult: (id: string, confirm: boolean, reason?: string) => supabase().rpc("respond_match_result", { p_match_id: id, p_confirm: confirm, p_reason: reason || undefined }),
  setEvents: (id: string, events: { user_id: string; event_type: string }[]) => supabase().rpc("set_match_events", { p_match_id: id, p_events: events }),
};

/** Members to invite, by name (the site's organizer search): active, not already in or invited. */
export async function searchInvitees(query: string, exclude: Set<string>) {
  const { data } = await supabase().from("profiles").select("id, display_name, avatar_path").ilike("display_name", `%${query.replace(/[%_\\]/g, "")}%`).eq("status", "active").limit(10);
  return ((data ?? []) as { id: string; display_name: string; avatar_path: string | null }[]).filter((p) => !exclude.has(p.id));
}
