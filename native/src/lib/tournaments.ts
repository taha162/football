import { assignGroups, computeStandings, groupStage, knockoutFromGroups, singleElimination, type FixtureSpec } from "./shared/tournament";
import { supabase } from "./supabase";

export interface TournamentRow {
  id: string;
  name: string;
  status: string;
  starts_on: string;
  ends_on: string;
  format: string;
  tournament_format: string;
  team_capacity: number;
  registration_deadline: string;
  city: { name_ar: string } | null;
  teams: { status: string }[];
}

export interface Tournament {
  id: string;
  name: string;
  status: string;
  description: string | null;
  eligibility: string | null;
  rules: string | null;
  prizes: string | null;
  city_id: string;
  venue_id: string | null;
  format: string;
  tournament_format: "round_robin" | "single_elimination" | "groups_knockout";
  team_capacity: number;
  group_count: number;
  advance_per_group: number;
  min_team_size: number;
  registration_deadline: string;
  starts_on: string;
  ends_on: string;
  entry_fee: number | null;
  currency: string;
  points_win: number;
  points_draw: number;
  points_loss: number;
  organizer_id: string;
  is_hidden: boolean;
  hidden_reason: string | null;
  city: { id: string; name_ar: string } | null;
  venue: { id: string; name: string } | null;
  organizer: { id: string; display_name: string } | null;
}

export interface Registration {
  id: string;
  team_id: string;
  status: string;
  group_label: string | null;
  created_at: string;
  team: { id: string; name: string; logo_path: string | null } | null;
}

export interface Fixture {
  id: string;
  stage: "group" | "knockout";
  round: number;
  match_number: number;
  group_label: string | null;
  home_team_id: string | null;
  away_team_id: string | null;
  scheduled_at: string | null;
  location_note: string | null;
  status: "scheduled" | "completed" | "cancelled";
  home_score: number | null;
  away_score: number | null;
  home_penalties: number | null;
  away_penalties: number | null;
  is_bye: boolean;
  winner_team_id: string | null;
  result_status: "none" | "submitted" | "confirmed" | "disputed";
  dispute_reason: string | null;
}

/** Current (or past) tournaments open to see (the site's /tournaments). */
export async function listTournaments(past: boolean): Promise<TournamentRow[]> {
  let q = supabase()
    .from("tournaments")
    .select("id, name, status, starts_on, ends_on, format, tournament_format, team_capacity, registration_deadline, city:cities(name_ar), teams:tournament_teams(status)")
    .neq("status", "draft")
    .limit(50);
  q = past ? q.in("status", ["completed", "cancelled"]).order("starts_on", { ascending: false }) : q.in("status", ["registration_open", "registration_closed", "in_progress"]).order("starts_on");
  const { data } = await q;
  return (data ?? []) as unknown as TournamentRow[];
}

/** The member's own tournaments, as organizer (the site's /manage/tournaments). */
export async function myTournaments(userId: string): Promise<TournamentRow[]> {
  const { data } = await supabase()
    .from("tournaments")
    .select("id, name, status, starts_on, ends_on, format, tournament_format, team_capacity, registration_deadline, city:cities(name_ar), teams:tournament_teams(status)")
    .eq("organizer_id", userId)
    .order("starts_on", { ascending: false });
  return (data ?? []) as unknown as TournamentRow[];
}

/** Everything a tournament's page shows. */
export async function loadTournament(id: string, userId: string) {
  const db = supabase();
  const [t, teams, fixtures, announcements, managed, conversation] = await Promise.all([
    db.from("tournaments").select("*, city:cities(id, name_ar), venue:venues(id, name), organizer:profiles!tournaments_organizer_id_fkey(id, display_name)").eq("id", id).maybeSingle(),
    db.from("tournament_teams").select("*, team:teams(id, name, logo_path)").eq("tournament_id", id).order("created_at"),
    db.from("tournament_matches").select("*").eq("tournament_id", id).order("stage").order("round").order("match_number"),
    db.from("tournament_announcements").select("*").eq("tournament_id", id).order("created_at", { ascending: false }).limit(20),
    db.from("team_members").select("team:teams(id, name, is_archived)").eq("user_id", userId).in("role", ["captain", "manager"]),
    db.rpc("entity_conversation_id", { p_kind: "tournament", p_entity_id: id }),
  ]);
  return {
    tournament: (t.data as unknown as Tournament | null) ?? null,
    teams: (teams.data ?? []) as unknown as Registration[],
    fixtures: (fixtures.data ?? []) as Fixture[],
    announcements: (announcements.data ?? []) as { id: string; title: string; body: string; created_at: string }[],
    managed: ((managed.data ?? []) as unknown as { team: { id: string; name: string; is_archived: boolean } | null }[]).flatMap((r) => (r.team && !r.team.is_archived ? [r.team] : [])),
    conversationId: (conversation.data as string | null) ?? null,
  };
}

export { computeStandings };

/**
 * The fixtures from the approved teams, as the site's generateFixturesAction
 * makes them (registration order is the seeding; the shared rules in
 * lib/shared/tournament.ts), then saved by save_tournament_fixtures, which
 * lets only the organizer save them, once.
 */
export async function generateFixtures(tournament: Tournament, teams: Registration[], existing: Fixture[]) {
  const approved = teams.filter((x) => x.status === "approved").sort((a, b) => a.created_at.localeCompare(b.created_at));
  const seeded = approved.map((x) => x.team_id);
  if (seeded.length < 2) return { error: "not_enough_teams" as const };
  let fixtures: FixtureSpec[];
  let groups: Record<string, string> | undefined;
  try {
    if (tournament.tournament_format === "round_robin") {
      fixtures = groupStage(Object.fromEntries(seeded.map((teamId) => [teamId, "A"])));
    } else if (tournament.tournament_format === "single_elimination") {
      fixtures = singleElimination(seeded);
    } else if (existing.length === 0) {
      groups = assignGroups(seeded, tournament.group_count);
      fixtures = groupStage(groups);
    } else {
      const assigned = Object.fromEntries(approved.filter((x) => x.group_label).map((x) => [x.team_id, x.group_label!]));
      const labels = [...new Set(Object.values(assigned))].sort();
      const rules = { win: tournament.points_win, draw: tournament.points_draw, loss: tournament.points_loss };
      const byGroup = Object.fromEntries(
        labels.map((label) => {
          const members = seeded.filter((teamId) => assigned[teamId] === label);
          const matches = existing.filter((m) => m.stage === "group" && m.group_label === label);
          return [label, computeStandings(members, matches, rules, seeded)];
        }),
      );
      fixtures = knockoutFromGroups(byGroup, tournament.advance_per_group);
    }
  } catch {
    return { error: "not_enough_teams" as const };
  }
  const { error } = await supabase().rpc("save_tournament_fixtures", { p_tournament_id: tournament.id, p_fixtures: fixtures, p_groups: groups });
  return error ? { error } : { ok: true as const };
}

export interface TournamentInput {
  name: string;
  city_id: string;
  venue_id?: string;
  format: string;
  tournament_format: Tournament["tournament_format"];
  team_capacity: number;
  group_count: number;
  advance_per_group: number;
  min_team_size: number;
  deadline: string;
  starts_on: string;
  ends_on: string;
  entry_fee?: number;
  description?: string;
  eligibility?: string;
  rules?: string;
  prizes?: string;
  points_win: number;
  points_draw: number;
  points_loss: number;
}

/** Every tournament action, as the site's server actions call them (the database checks each). */
export const tournamentActions = {
  upsert: (id: string | null, v: TournamentInput) =>
    supabase().rpc("upsert_tournament", {
      p_tournament_id: id,
      p_name: v.name,
      p_city_id: v.city_id,
      p_format: v.format,
      p_tournament_format: v.tournament_format,
      p_team_capacity: v.team_capacity,
      p_registration_deadline_local: v.deadline,
      p_starts_on: v.starts_on,
      p_ends_on: v.ends_on,
      p_description: v.description,
      p_venue_id: v.venue_id,
      p_group_count: v.tournament_format === "groups_knockout" ? v.group_count : 1,
      p_advance_per_group: v.advance_per_group,
      p_min_team_size: v.min_team_size,
      p_entry_fee: v.entry_fee,
      p_eligibility: v.eligibility,
      p_rules: v.rules,
      p_prizes: v.prizes,
      p_points_win: v.points_win,
      p_points_draw: v.points_draw,
      p_points_loss: v.points_loss,
    }),
  status: (id: string, status: "registration_open" | "registration_closed" | "completed" | "cancelled") => supabase().rpc("set_tournament_status", { p_tournament_id: id, p_status: status }),
  register: (id: string, team: string) => supabase().rpc("register_tournament_team", { p_tournament_id: id, p_team_id: team }),
  withdraw: (id: string, team: string) => supabase().rpc("withdraw_tournament_team", { p_tournament_id: id, p_team_id: team }),
  decide: (registration: string, approve: boolean) => supabase().rpc("decide_tournament_registration", { p_registration_id: registration, p_approve: approve }),
  schedule: (match: string, when: string | null, note: string) => supabase().rpc("set_tournament_fixture_schedule", { p_match_id: match, p_scheduled_local: when, p_location_note: note || undefined }),
  result: (match: string, home: number, away: number, hp?: number, ap?: number) => supabase().rpc("record_tournament_result", { p_match_id: match, p_home_score: home, p_away_score: away, p_home_penalties: hp, p_away_penalties: ap }),
  confirm: (match: string) => supabase().rpc("confirm_tournament_result", { p_match_id: match }),
  dispute: (match: string, reason: string) => supabase().rpc("dispute_tournament_result", { p_match_id: match, p_reason: reason }),
  announce: (id: string, title: string, body: string) => supabase().rpc("post_tournament_announcement", { p_tournament_id: id, p_title: title, p_body: body }),
};
