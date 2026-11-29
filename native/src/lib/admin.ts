import { siteApi } from "./api";
import { siteUpload, type UploadFile } from "./media";
import { supabase } from "./supabase";

/**
 * The admin and moderator pages (the site's /admin): what they read comes
 * straight from the database, whose policies let only moderators and admins
 * see it; every action goes through the site (/api/app/admin), where the
 * database checks the role again, as on the site.
 */

export const ADMIN_SECTIONS = ["overview", "reports", "users", "venues", "content", "bookings", "promotions", "audit", "settings"] as const;
export type AdminSection = (typeof ADMIN_SECTIONS)[number];
/** Admins only; moderators see the rest. */
export const ADMIN_ONLY: AdminSection[] = ["users", "promotions", "audit", "settings"];

export const STAT_KEYS = [
  "users", "users_new_7d", "users_suspended", "matches_upcoming", "matches_completed_30d", "matches_cancelled_30d",
  "participations_30d", "teams", "venues", "venues_pending_verification", "bookings_pending", "bookings_confirmed_30d",
  "tournaments_active", "reports_open",
] as const;

export const REPORT_STATUSES = ["open", "in_review", "resolved", "dismissed"] as const;
export const VERIFICATION = ["pending", "unverified", "verified", "rejected"] as const;
export const CONTENT_KINDS = ["match", "team", "tournament"] as const;

export async function adminAction(op: string, input: Record<string, unknown>): Promise<{ ok?: boolean; message?: string; error?: string; field?: { name: string; error: string } | null }> {
  return siteApi("/api/app/admin", { op, ...input }, true);
}

export async function loadStats() {
  const { data, error } = await supabase().rpc("admin_stats");
  return { stats: (data ?? {}) as Record<string, number> & { computed_at?: string }, error: Boolean(error) };
}

export interface Report {
  id: string;
  target_type: string;
  target_id: string;
  category: string;
  details: string | null;
  status: string;
  resolution_note: string | null;
  snapshot: Record<string, unknown> | null;
  created_at: string;
  reporter: { id: string; display_name: string } | null;
}

export async function loadReports(status: string) {
  const { data } = await supabase()
    .from("reports")
    .select("*, reporter:profiles!reports_reporter_id_fkey(id, display_name)")
    .eq("status", status)
    .order("created_at", { ascending: status === "open" })
    .order("id", { ascending: status === "open" })
    .limit(100);
  const rows = (data ?? []) as Report[];
  const ids = rows.flatMap((r) => (r.target_type === "message" && /^\d+$/.test(r.target_id) ? [Number(r.target_id)] : []));
  const media = ids.length ? ((await siteApi<{ media?: Record<string, { image?: string; voice?: string; video?: string }> }>("/api/app/reported-media", { message_ids: ids }, true)).media ?? {}) : {};
  return { rows, media };
}

export interface AdminUser {
  id: string;
  display_name: string;
  email: string | null;
  phone: string | null;
  status: string;
  created_at: string;
  roles: string[];
}

export async function loadUsers(q: string, page: number) {
  const db = supabase();
  const { data } = await db.rpc("admin_list_users", { p_search: q || undefined, p_limit: 51, p_offset: page * 50 });
  const all = (data ?? []) as AdminUser[];
  const rows = all.slice(0, 50);
  const { data: withApp } = rows.length ? await db.rpc("admin_users_with_second_factor", { p_user_ids: rows.map((u) => u.id) }) : { data: [] };
  return { rows, more: all.length > 50, secondFactor: new Set<string>((withApp ?? []) as string[]) };
}

export interface DeletionPreview {
  display_name: string;
  blockers: { self: boolean; admin: boolean; owns_venues: string[] };
  matches: number;
  tournaments: number;
  messages: number;
  bookings: number;
  upcoming_bookings: number;
  teams: number;
  reviews: number;
}

export async function deletionPreview(userId: string): Promise<DeletionPreview | null> {
  const { data, error } = await supabase().rpc("admin_user_deletion_preview", { p_user_id: userId });
  return error || !data ? null : (data as unknown as DeletionPreview);
}

export interface AdminVenue {
  id: string;
  name: string;
  address: string | null;
  phone: string | null;
  created_at: string;
  verification_status: string;
  verification_note: string | null;
  is_hidden: boolean;
  city: { name_ar: string } | null;
  owner: { role: string; profile: { id: string; display_name: string } | null }[];
}

export async function loadVenues(status: string) {
  const { data } = await supabase()
    .from("venues")
    .select("id, name, address, phone, created_at, verification_status, verification_note, is_hidden, city:cities(name_ar), owner:venue_staff(role, profile:profiles!venue_staff_user_id_fkey(id, display_name))")
    .eq("verification_status", status)
    .order("created_at")
    .order("id")
    .limit(100);
  return (data ?? []) as unknown as AdminVenue[];
}

export interface ContentRow {
  id: string;
  name: string;
  created_at: string;
  is_hidden: boolean;
  status?: string;
}

export async function loadContent(kind: (typeof CONTENT_KINDS)[number], q: string): Promise<ContentRow[]> {
  const db = supabase();
  const term = q.slice(0, 80).replace(/[%_\\]/g, "");
  if (kind === "match") {
    let query = db.from("matches").select("id, title, created_at, is_hidden, status").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
    if (term) query = query.ilike("title", `%${term}%`);
    const { data } = await query;
    return ((data ?? []) as { id: string; title: string; created_at: string; is_hidden: boolean; status: string }[]).map((m) => ({ id: m.id, name: m.title, created_at: m.created_at, is_hidden: m.is_hidden, status: m.status }));
  }
  const table = kind === "team" ? "teams" : "tournaments";
  let query = db.from(table).select(kind === "team" ? "id, name, created_at, is_hidden" : "id, name, created_at, is_hidden, status").order("created_at", { ascending: false }).order("id", { ascending: false }).limit(50);
  if (term) query = query.ilike("name", `%${term}%`);
  const { data } = await query;
  return (data ?? []) as unknown as ContentRow[];
}

export interface AdminBooking {
  id: string;
  status: string;
  kind: string;
  starts_at: string;
  price_total: number;
  currency: string;
  venue: { id: string; name: string } | null;
  requester: { id: string; display_name: string } | null;
}

export async function loadBookings() {
  const { data } = await supabase()
    .from("bookings")
    .select("id, status, kind, starts_at, price_total, currency, created_at, venue:venues(id, name), requester:profiles!bookings_requested_by_fkey(id, display_name)")
    .order("created_at", { ascending: false })
    .order("id", { ascending: false })
    .limit(100);
  return (data ?? []) as unknown as AdminBooking[];
}

export interface AuditRow {
  id: number;
  created_at: string;
  action: string;
  entity_type: string;
  entity_id: string | null;
  details: unknown;
  actor: { display_name: string } | null;
}

/** Newest first, 50 at a time, continuing from the oldest shown (as the site does). */
export async function loadAudit(before: number | null) {
  let query = supabase().from("audit_logs").select("*, actor:profiles!audit_logs_actor_id_fkey(display_name)").order("id", { ascending: false }).limit(51);
  if (before) query = query.lt("id", before);
  const { data } = await query;
  const all = (data ?? []) as AuditRow[];
  return { rows: all.slice(0, 50), older: all.length > 50 ? all[49].id : null };
}

export interface Setting {
  key: string;
  value: unknown;
  description: string | null;
}
export interface CityRow {
  id: string;
  slug: string;
  name_en: string;
  name_ar: string;
  country_code: string;
  timezone: string;
  currency: string;
  is_active: boolean;
}

export async function loadSettings() {
  const db = supabase();
  const [{ data: settings }, { data: cities }, { data: areas }] = await Promise.all([
    // Telegram's settings do nothing since Telegram sign-up was removed.
    db.from("platform_settings").select("*").not("key", "like", "telegram.%").order("key"),
    db.from("cities").select("*").order("sort_order"),
    db.from("areas").select("*").order("slug"),
  ]);
  return {
    settings: (settings ?? []) as Setting[],
    cities: (cities ?? []) as CityRow[],
    areas: (areas ?? []) as { id: string; slug: string; name_ar: string; city_id: string }[],
  };
}

export interface Campaign {
  id: string;
  body: string;
  city_id: string | null;
  status: "sending" | "stopped" | "done";
  recipients: number;
  created_by_name: string | null;
  created_at: string;
  queued: number;
  sending: number;
  sent: number;
  failed: number;
  skipped: number;
  image_path?: string | null;
  place_name?: string | null;
  link_url?: string | null;
}

export async function loadPromotions() {
  const db = supabase();
  const [{ data: audience, error }, { data: campaigns }, { data: summary }, { data: cities }, { data: venues }, status] = await Promise.all([
    db.rpc("admin_whatsapp_audience"),
    db.rpc("admin_whatsapp_campaigns", { p_limit: 20 }),
    db.rpc("admin_whatsapp_summary"),
    db.from("cities").select("id, name_ar").order("sort_order"),
    db.from("venues").select("id, name, address").eq("is_hidden", false).not("latitude", "is", null).not("longitude", "is", null).order("name").limit(300),
    siteUpload<{ canSend?: boolean; bot?: string }>("/api/app/promotion", { op: "status" }, {}),
  ]);
  const s = summary as { promo_left_today: number; opted_in: number; schema?: number } | null;
  return {
    audience: (audience ?? { total: 0, by_city: {} }) as { total: number; by_city: Record<string, number> },
    audienceError: Boolean(error),
    campaigns: (campaigns ?? []) as Campaign[],
    summary: s,
    media: (s?.schema ?? 0) >= 31,
    cities: (cities ?? []) as { id: string; name_ar: string }[],
    venues: (venues ?? []) as { id: string; name: string; address: string | null }[],
    canSend: status.canSend ?? false,
    bot: status.bot ?? (status.error ? "unreachable" : "not_configured"),
  };
}

export const promotions = {
  start: (v: { body: string; city_id?: string; venue_id?: string; link?: string }, image: UploadFile) =>
    siteUpload<{ ok?: boolean; recipients?: number; field?: { name: string; error: string } | null }>(
      "/api/app/promotion",
      { op: "start", body: v.body, ...(v.city_id ? { city_id: v.city_id } : {}), ...(v.venue_id ? { venue_id: v.venue_id } : {}), ...(v.link ? { link: v.link } : {}) },
      { image },
    ),
  stop: (id: string) => siteUpload<{ ok?: boolean }>("/api/app/promotion", { op: "stop", campaign_id: id }, {}),
};
