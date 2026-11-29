import { supabase } from "./supabase";

export const TEAM_CARD = "id, name, logo_path, description, visibility, join_policy, skill_level, preferred_format, city:cities(name_ar), area:areas(name_ar), members:team_members(count)";

export interface TeamCard {
  id: string;
  name: string;
  logo_path: string | null;
  description: string | null;
  visibility: "public" | "private";
  join_policy: "request" | "invite_only";
  skill_level: string | null;
  preferred_format: string | null;
  city: { name_ar: string } | null;
  area: { name_ar: string } | null;
  members: { count: number }[];
}

export interface TeamFilters {
  q?: string;
  city?: string;
  area?: string;
  format?: string;
  skill?: string;
}

const PAGE = 18;

/** Public teams (the site's /teams search), newest first. */
export async function listTeams(page: number, f: TeamFilters): Promise<{ items: TeamCard[]; more: boolean }> {
  let q = supabase()
    .from("teams")
    .select(TEAM_CARD)
    .eq("is_archived", false)
    .eq("is_hidden", false)
    .eq("visibility", "public")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .range(page * PAGE, page * PAGE + PAGE);
  if (f.q?.trim()) q = q.ilike("name", `%${f.q.trim().replace(/[%_\\]/g, "")}%`);
  if (f.city) q = q.eq("city_id", f.city);
  if (f.area) q = q.eq("area_id", f.area);
  if (f.format) q = q.eq("preferred_format", f.format);
  if (f.skill) q = q.eq("skill_level", f.skill);
  const { data } = await q;
  const rows = (data ?? []) as unknown as TeamCard[];
  return { items: rows.slice(0, PAGE), more: rows.length > PAGE };
}

/** The member's teams (not archived) and their role in each. */
export async function myTeams(userId: string): Promise<{ role: string; team: TeamCard }[]> {
  const { data } = await supabase().from("team_members").select(`role, team:teams(${TEAM_CARD}, is_archived)`).eq("user_id", userId);
  return ((data ?? []) as unknown as { role: string; team: (TeamCard & { is_archived: boolean }) | null }[]).flatMap((r) => (r.team && !r.team.is_archived ? [{ role: r.role, team: r.team }] : []));
}

export interface TeamDetail {
  id: string;
  name: string;
  logo_path: string | null;
  description: string | null;
  visibility: "public" | "private";
  join_policy: "request" | "invite_only";
  skill_level: string | null;
  preferred_format: string | null;
  preferred_formation: string | null;
  city_id: string;
  area_id: string | null;
  home_venue_id: string | null;
  is_archived: boolean;
  is_hidden: boolean;
  hidden_reason: string | null;
  city: { id: string; name_ar: string } | null;
  area: { name_ar: string } | null;
  home_venue: { id: string; name: string } | null;
}

export interface Member {
  user_id: string;
  role: "captain" | "manager" | "player";
  position: string | null;
  profile: { id: string; display_name: string; avatar_path: string | null; skill_level: string | null } | null;
}

export interface TeamMatch {
  id: string;
  title: string;
  starts_at: string;
  status: string;
  home_team_id: string | null;
  away_team_id: string | null;
  result: { home_score: number; away_score: number; status: string }[] | { home_score: number; away_score: number; status: string } | null;
}

export interface Recruitment {
  id: string;
  title: string;
  description: string | null;
  positions: string[];
  players_needed: number;
  skill_level: string | null;
  status: string;
  expires_at: string;
}

export async function getTeam(id: string): Promise<TeamDetail | null> {
  const { data } = await supabase().from("teams").select("*, city:cities(id, name_ar), area:areas(name_ar), home_venue:venues(id, name)").eq("id", id).maybeSingle();
  return (data as unknown as TeamDetail | null) ?? null;
}

export async function teamMembers(id: string): Promise<Member[]> {
  const { data } = await supabase().from("team_members").select("user_id, role, position, profile:profiles(id, display_name, avatar_path, skill_level)").eq("team_id", id).order("joined_at");
  const order = { captain: 0, manager: 1, player: 2 } as const;
  return ((data ?? []) as unknown as Member[]).sort((a, b) => order[a.role] - order[b.role]);
}

/** Everything the team's page shows. */
export async function loadTeamPage(id: string, userId: string) {
  const db = supabase();
  const [team, members, matches, recruitment, myRequest, conversation] = await Promise.all([
    getTeam(id),
    teamMembers(id),
    db.from("matches").select("id, title, starts_at, status, home_team_id, away_team_id, result:match_results(home_score, away_score, status)").or(`team_id.eq.${id},home_team_id.eq.${id},away_team_id.eq.${id}`).order("starts_at", { ascending: false }).limit(30),
    db.from("team_recruitment").select("*").eq("team_id", id).eq("status", "open").gt("expires_at", new Date().toISOString()),
    db.from("team_join_requests").select("id").eq("team_id", id).eq("user_id", userId).eq("status", "pending").maybeSingle(),
    db.rpc("entity_conversation_id", { p_kind: "team", p_entity_id: id }),
  ]);
  return {
    team,
    members,
    matches: (matches.data ?? []) as unknown as TeamMatch[],
    recruitment: (recruitment.data ?? []) as Recruitment[],
    myRequestId: (myRequest.data as { id: string } | null)?.id ?? null,
    conversationId: (conversation.data as string | null) ?? null,
  };
}

/** Wins, draws and losses from results the other team confirmed (the site's teamRecord). */
export function teamRecord(teamId: string, matches: TeamMatch[]) {
  let won = 0;
  let drawn = 0;
  let lost = 0;
  for (const m of matches) {
    const r = Array.isArray(m.result) ? m.result[0] : m.result;
    if (!r || r.status !== "confirmed" || !m.home_team_id || !m.away_team_id) continue;
    const mine = m.home_team_id === teamId ? r.home_score : r.away_score;
    const theirs = m.home_team_id === teamId ? r.away_score : r.home_score;
    if (mine > theirs) won++;
    else if (mine < theirs) lost++;
    else drawn++;
  }
  return { won, drawn, lost, played: won + drawn + lost };
}

/** What the manage screen adds: requests, invitations, recruitment adverts. */
export async function loadTeamManage(id: string) {
  const db = supabase();
  const [requests, invitations, recruitment] = await Promise.all([
    db.from("team_join_requests").select("id, user_id, position, message, profile:profiles!team_join_requests_user_id_fkey(id, display_name, avatar_path)").eq("team_id", id).eq("status", "pending").order("created_at"),
    db.from("team_invitations").select("id, invitee:profiles!team_invitations_invitee_id_fkey(id, display_name)").eq("team_id", id).eq("status", "pending"),
    db.from("team_recruitment").select("*").eq("team_id", id).order("created_at", { ascending: false }).limit(20),
  ]);
  return {
    requests: (requests.data ?? []) as unknown as { id: string; user_id: string; position: string | null; message: string | null; profile: { id: string; display_name: string; avatar_path: string | null } | null }[],
    invitations: (invitations.data ?? []) as unknown as { id: string; invitee: { id: string; display_name: string } | null }[],
    recruitment: (recruitment.data ?? []) as Recruitment[],
  };
}

export interface TeamInput {
  name: string;
  city_id: string;
  area_id?: string;
  description?: string;
  visibility: "public" | "private";
  join_policy: "request" | "invite_only";
  skill_level?: string;
  preferred_format?: string;
  preferred_formation?: string;
  home_venue_id?: string;
}

/** Every team action, as the site's server actions call them (the database checks each). */
export const teamActions = {
  create: (v: TeamInput) =>
    supabase().rpc("create_team", { p_name: v.name, p_city_id: v.city_id, p_area_id: v.area_id, p_description: v.description, p_visibility: v.visibility, p_join_policy: v.join_policy, p_skill_level: v.skill_level, p_preferred_format: v.preferred_format, p_preferred_formation: v.preferred_formation }),
  update: (id: string, v: TeamInput) =>
    supabase().rpc("update_team", { p_team_id: id, p_name: v.name, p_city_id: v.city_id, p_area_id: v.area_id, p_description: v.description, p_visibility: v.visibility, p_join_policy: v.join_policy, p_skill_level: v.skill_level, p_preferred_format: v.preferred_format, p_preferred_formation: v.preferred_formation, p_home_venue_id: v.home_venue_id }),
  invite: (team: string, user: string) => supabase().rpc("invite_to_team", { p_team_id: team, p_user_id: user }),
  revoke: (invitation: string) => supabase().rpc("revoke_team_invitation", { p_invitation_id: invitation }),
  requestJoin: (team: string, position: string | null, message: string, recruitment?: string) =>
    supabase().rpc("request_to_join_team", { p_team_id: team, p_position: position ?? undefined, p_message: message || undefined, p_recruitment_id: recruitment }),
  withdraw: (request: string) => supabase().rpc("withdraw_join_request", { p_request_id: request }),
  decide: (request: string, approve: boolean) => supabase().rpc("decide_join_request", { p_request_id: request, p_approve: approve }),
  setRole: (team: string, user: string, role: string) => supabase().rpc("set_team_member_role", { p_team_id: team, p_user_id: user, p_role: role }),
  remove: (team: string, user: string) => supabase().rpc("remove_team_member", { p_team_id: team, p_user_id: user }),
  leave: (team: string) => supabase().rpc("leave_team", { p_team_id: team }),
  setMyPosition: (team: string, position: string) => supabase().rpc("set_my_team_position", { p_team_id: team, p_position: position }),
  archive: (team: string) => supabase().rpc("archive_team", { p_team_id: team }),
  recruit: (team: string, v: { title: string; description?: string; positions: string[]; players_needed: number; skill_level?: string; expires_in_days: number }) =>
    supabase().rpc("create_recruitment", { p_team_id: team, p_title: v.title, p_description: v.description, p_positions: v.positions, p_players_needed: v.players_needed, p_skill_level: v.skill_level, p_expires_in_days: v.expires_in_days }),
  closeRecruitment: (id: string) => supabase().rpc("close_recruitment", { p_recruitment_id: id }),
};
