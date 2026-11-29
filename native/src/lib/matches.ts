import texts from "./site-texts.json";
import { supabase } from "./supabase";

/** What a match card shows (the site's MATCH_CARD_SELECT, trimmed to what the phone shows). */
export const MATCH_CARD = "id, title, status, starts_at, ends_at, format, total_players, reserved_spots, confirmed_count, waitlist_count, price_per_player, currency, join_policy, area:areas(name_ar), city:cities(name_ar), venue:venues(id, name)";

export interface MatchCard {
  id: string;
  title: string;
  status: string;
  starts_at: string;
  ends_at: string;
  format: string;
  total_players: number;
  reserved_spots: number;
  confirmed_count: number;
  waitlist_count: number;
  price_per_player: number;
  currency: string;
  join_policy: string;
  area: { name_ar: string } | null;
  city: { name_ar: string } | null;
  venue: { id: string; name: string } | null;
}

/** "5v5" → "5 × 5". */
export const formatLabel = (format: string) => format.replace("v", " × ");
/** The site's words for a match's state. */
export const STATUS = texts.matchStatus as Record<string, string>;

export const openSpots = (m: Pick<MatchCard, "total_players" | "reserved_spots" | "confirmed_count">) =>
  Math.max(0, m.total_players - m.reserved_spots - m.confirmed_count);

const PAGE = 20;

/** Everything the site's match search can narrow by (search_matches). */
export interface MatchFilters {
  query?: string;
  city?: string | null;
  area?: string;
  /** "YYYY-MM-DD", Baghdad. */
  dateFrom?: string;
  dateTo?: string;
  /** "HH:MM", Baghdad. */
  timeFrom?: string;
  timeTo?: string;
  format?: string;
  skill?: string;
  maxPrice?: number;
  position?: string;
  minSlots?: number;
  bookingConfirmed?: boolean;
  joinPolicy?: string;
  /** Full matches too (the default). */
  includeFull?: boolean;
  near?: { lat: number; lng: number; radiusKm: number };
  sort?: "time" | "relevance" | "distance";
}

/** How many filters are in use (the city and the order aside). */
export const activeFilterCount = (f: MatchFilters) =>
  [f.area, f.dateFrom || f.dateTo, f.timeFrom || f.timeTo, f.format, f.skill, f.maxPrice, f.position, f.minSlots, f.bookingConfirmed, f.joinPolicy, f.includeFull === false || undefined, f.near].filter(Boolean).length;

/** Upcoming matches the member may see (the site's search_matches; its rules apply). */
export async function searchMatches(page: number, filters: MatchFilters = {}): Promise<{ items: MatchCard[]; more: boolean }> {
  const f = filters;
  const args: Record<string, unknown> = {
    p_sort: f.sort ?? (f.near ? "distance" : "time"),
    p_include_full: f.includeFull ?? true,
    p_limit: PAGE + 1,
    p_offset: page * PAGE,
    p_query: f.query?.trim() || undefined,
    p_city_id: f.city || undefined,
    p_area_id: f.area,
    p_date_from: f.dateFrom,
    p_date_to: f.dateTo,
    p_time_from: f.timeFrom,
    p_time_to: f.timeTo,
    p_format: f.format,
    p_skill_level: f.skill,
    p_max_price: f.maxPrice,
    p_position: f.position,
    p_min_open_slots: f.minSlots,
    p_booking_confirmed: f.bookingConfirmed || undefined,
    p_join_policy: f.joinPolicy,
    p_lat: f.near?.lat,
    p_lng: f.near?.lng,
    p_radius_km: f.near?.radiusKm,
  };
  for (const k of Object.keys(args)) if (args[k] === undefined) delete args[k];
  const { data, error } = await supabase().rpc("search_matches", args).select(MATCH_CARD);
  if (error) throw error;
  const rows = (data ?? []) as unknown as MatchCard[];
  return { items: rows.slice(0, PAGE), more: rows.length > PAGE };
}

/** The member's own coming matches (as a player). */
export async function myUpcomingMatches(userId: string): Promise<MatchCard[]> {
  const { data } = await supabase()
    .from("match_participants")
    .select(`match:matches(${MATCH_CARD})`)
    .eq("user_id", userId)
    .in("status", ["confirmed", "pending"])
    .limit(50);
  const now = Date.now();
  return ((data ?? []) as unknown as { match: MatchCard | null }[])
    .flatMap((r) => (r.match && Date.parse(r.match.starts_at) > now - 2 * 3600_000 && r.match.status !== "cancelled" ? [r.match] : []))
    .sort((a, b) => Date.parse(a.starts_at) - Date.parse(b.starts_at))
    .slice(0, 10);
}

export interface Face {
  id: string;
  display_name: string;
  avatar_path: string | null;
}

/** The first players of each match, to show their faces on its card (the site's getFaces). */
export async function matchFaces(matchIds: string[], perMatch = 5): Promise<Map<string, Face[]>> {
  const faces = new Map<string, Face[]>();
  const ids = [...new Set(matchIds)].slice(0, 24);
  if (!ids.length) return faces;
  const { data } = await supabase()
    .from("match_participants")
    .select("match_id, profile:profiles!match_participants_user_id_fkey(id, display_name, avatar_path)")
    .in("match_id", ids)
    .eq("status", "confirmed")
    .order("joined_at")
    .limit(ids.length * 30);
  for (const row of (data ?? []) as unknown as { match_id: string; profile: Face | null }[]) {
    const list = faces.get(row.match_id) ?? [];
    if (row.profile && list.length < perMatch) list.push(row.profile);
    faces.set(row.match_id, list);
  }
  return faces;
}

/** Matches for the member (the site's dashboard suggestions): their city, the best fit first, with places left. */
export async function suggestedMatches(cityId: string | null, limit = 8): Promise<MatchCard[]> {
  const { data } = await supabase()
    .rpc("search_matches", { p_sort: "relevance", p_include_full: false, p_limit: limit, p_offset: 0, ...(cityId ? { p_city_id: cityId } : {}) })
    .select(MATCH_CARD);
  return (data ?? []) as unknown as MatchCard[];
}

export type MyRole = "organizer" | "participant" | "pending" | "waitlisted";

/** The member's matches (the site's getMyMatches): organised, joined, requested or waiting; coming or past. */
export async function myMatches(userId: string, scope: "upcoming" | "past"): Promise<(MatchCard & { role: MyRole })[]> {
  const db = supabase();
  const [{ data: organized }, { data: joined }, { data: waiting }] = await Promise.all([
    db.from("matches").select(MATCH_CARD).eq("organizer_id", userId),
    db.from("match_participants").select(`status, match:matches(${MATCH_CARD})`).eq("user_id", userId).in("status", ["confirmed", "pending"]),
    db.from("match_waitlist").select(`match:matches(${MATCH_CARD})`).eq("user_id", userId).eq("status", "waiting"),
  ]);
  const map = new Map<string, MatchCard & { role: MyRole }>();
  for (const m of (organized ?? []) as unknown as MatchCard[]) map.set(m.id, { ...m, role: "organizer" });
  for (const row of (joined ?? []) as unknown as { status: string; match: MatchCard | null }[]) {
    if (row.match && !map.has(row.match.id)) map.set(row.match.id, { ...row.match, role: row.status === "pending" ? "pending" : "participant" });
  }
  for (const row of (waiting ?? []) as unknown as { match: MatchCard | null }[]) {
    if (row.match && !map.has(row.match.id)) map.set(row.match.id, { ...row.match, role: "waitlisted" });
  }
  const now = new Date().toISOString();
  const isPast = (m: MatchCard) => m.status === "completed" || m.status === "cancelled" || m.ends_at < now;
  return [...map.values()]
    .filter((m) => (scope === "past" ? isPast(m) : !isPast(m)))
    .sort((a, b) => (scope === "past" ? b.starts_at.localeCompare(a.starts_at) : a.starts_at.localeCompare(b.starts_at)));
}
