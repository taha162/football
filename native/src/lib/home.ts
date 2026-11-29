import { matchFaces, myUpcomingMatches, suggestedMatches, type Face, type MatchCard } from "./matches";
import { supabase } from "./supabase";
import type { VenueCardData } from "../ui/venue-card";

export interface Invitation {
  id: string;
  kind: "match" | "team";
  target: { id: string; title: string; starts_at?: string };
}

export interface HomeData {
  upcoming: MatchCard[];
  suggested: MatchCard[];
  faces: Map<string, Face[]>;
  invitations: Invitation[];
  pendingBookings: number;
  venues: VenueCardData[];
  stats: { played: number; friends: number; teams: number };
}

const VENUE_CARD = "id, name, cover_image_path, booking_mode, verification_status, city:cities(name_ar), area:areas(name_ar), fields:venue_fields(price_per_hour, is_active)";

/**
 * Everything the home screen shows, in one go (the site's dashboard and a
 * little more): the member's coming matches, matches that suit them, what
 * waits for an answer, venues in their city, and their numbers.
 */
export async function loadHome(userId: string, cityId: string | null): Promise<HomeData> {
  const db = supabase();
  const [upcoming, suggestedAll, matchInv, teamInv, staff, venues, played, friends, teams] = await Promise.all([
    myUpcomingMatches(userId),
    suggestedMatches(cityId),
    db.from("match_invitations").select("id, match:matches(id, title, starts_at)").eq("invitee_id", userId).eq("status", "pending"),
    db.from("team_invitations").select("id, team:teams(id, name)").eq("invitee_id", userId).eq("status", "pending"),
    db.from("venue_staff").select("venue_id").eq("user_id", userId),
    (() => {
      let q = db.from("venues").select(VENUE_CARD).eq("is_hidden", false).order("verification_status", { ascending: false }).order("name").limit(8);
      if (cityId) q = q.eq("city_id", cityId);
      return q;
    })(),
    db.from("match_participants").select("id, match:matches!inner(status)", { count: "exact", head: true }).eq("user_id", userId).eq("status", "confirmed").eq("match.status", "completed"),
    db.from("friendships").select("user_a", { count: "exact", head: true }).eq("status", "accepted").or(`user_a.eq.${userId},user_b.eq.${userId}`),
    db.from("team_members").select("team_id", { count: "exact", head: true }).eq("user_id", userId),
  ]);
  const mine = new Set(upcoming.map((m) => m.id));
  const suggested = suggestedAll.filter((m) => !mine.has(m.id)).slice(0, 6);
  const faces = await matchFaces([...upcoming.slice(0, 6), ...suggested].map((m) => m.id));

  let pendingBookings = 0;
  const venueIds = ((staff.data ?? []) as { venue_id: string }[]).map((v) => v.venue_id);
  if (venueIds.length) {
    const { count } = await db.from("bookings").select("id", { count: "exact", head: true }).eq("status", "requested").in("venue_id", venueIds);
    pendingBookings = count ?? 0;
  }

  const invitations: Invitation[] = [
    ...((matchInv.data ?? []) as unknown as { id: string; match: { id: string; title: string; starts_at: string } | null }[]).flatMap((i) =>
      i.match ? [{ id: i.id, kind: "match" as const, target: { id: i.match.id, title: i.match.title, starts_at: i.match.starts_at } }] : [],
    ),
    ...((teamInv.data ?? []) as unknown as { id: string; team: { id: string; name: string } | null }[]).flatMap((i) =>
      i.team ? [{ id: i.id, kind: "team" as const, target: { id: i.team.id, title: i.team.name } }] : [],
    ),
  ];

  return {
    upcoming,
    suggested,
    faces,
    invitations,
    pendingBookings,
    venues: (venues.data ?? []) as unknown as VenueCardData[],
    stats: { played: played.count ?? 0, friends: friends.count ?? 0, teams: teams.count ?? 0 },
  };
}

/** Accepting or declining an invitation (the site's respond_*_invitation). */
export async function answerInvitation(inv: Invitation, accept: boolean) {
  const db = supabase();
  return inv.kind === "match"
    ? db.rpc("respond_match_invitation", { p_invitation_id: inv.id, p_accept: accept })
    : db.rpc("respond_team_invitation", { p_invitation_id: inv.id, p_accept: accept });
}
