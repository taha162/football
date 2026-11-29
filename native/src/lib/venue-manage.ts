import { siteApi } from "./api";
import { supabase } from "./supabase";

export const FACILITIES = ["parking", "changing_rooms", "showers", "lighting", "cafeteria", "drinking_water", "seating", "wifi", "prayer_room", "first_aid", "equipment_rental", "covered"] as const;
export const SURFACES = ["artificial_turf", "natural_grass", "indoor", "futsal_court", "other"] as const;
export const FORMATS = ["5v5", "6v6", "7v7", "8v8", "9v9", "11v11"] as const;

export interface ManagedVenue {
  id: string;
  name: string;
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  phone: string | null;
  whatsapp: string | null;
  facilities: string[];
  city_id: string;
  area_id: string | null;
  cover_image_path: string | null;
  booking_mode: string;
  verification_status: string;
  verification_note: string | null;
  deposit_instructions: string | null;
  auto_confirm_bookings: boolean;
  buffer_minutes: number;
  min_notice_minutes: number;
  max_advance_days: number;
  cancellation_deadline_hours: number;
  cancellation_policy: string | null;
  city: { name_ar: string; currency: string } | null;
  fields: Field[];
  hours: { weekday: number; opens: string; closes: string }[];
  images: { id: string; path: string }[];
}

export interface Field {
  id: string;
  name: string;
  surface: string;
  formats: string[];
  is_covered: boolean;
  has_lights: boolean;
  price_per_hour: number;
  is_active: boolean;
  rules: { id?: string; weekdays: number[]; start_time: string; end_time: string; price_per_hour: number }[];
}

export interface StaffBooking {
  id: string;
  venue_id: string;
  field_id: string;
  kind: "customer" | "manual" | "block";
  status: string;
  starts_at: string;
  ends_at: string;
  expires_at: string | null;
  price_total: number;
  currency: string;
  customer_note: string | null;
  customer_name: string | null;
  decision_note: string | null;
  match_id: string | null;
  deposit_amount: number | null;
  deposit_status: string | null;
  deposit_reference: string | null;
  field: { name: string } | null;
  requester: { display_name: string } | null;
}

/** The venues the member runs, with their role (the site's /manage/venues). */
export async function myVenues(userId: string) {
  const { data } = await supabase()
    .from("venue_staff")
    .select("role, venue:venues(id, name, cover_image_path, booking_mode, verification_status, city:cities(name_ar), area:areas(name_ar), fields:venue_fields(price_per_hour, is_active))")
    .eq("user_id", userId);
  return ((data ?? []) as unknown as { role: string; venue: Record<string, unknown> | null }[]).flatMap((r) => (r.venue ? [{ role: r.role, venue: r.venue }] : []));
}

export async function loadManagedVenue(id: string, userId: string) {
  const db = supabase();
  const [{ data: v }, { data: role }, { data: settings }] = await Promise.all([
    db.from("venues").select("*, city:cities(name_ar, currency), fields:venue_fields(*, rules:venue_pricing_rules(*)), hours:venue_opening_hours(*), images:venue_images(*)").eq("id", id).maybeSingle(),
    db.from("venue_staff").select("role").eq("venue_id", id).eq("user_id", userId).maybeSingle(),
    db.from("platform_settings").select("key, value").eq("is_public", true).in("key", ["booking.deposit_amount"]),
  ]);
  const amount = Number(((settings ?? []) as { key: string; value: unknown }[]).find((s) => s.key === "booking.deposit_amount")?.value);
  return {
    venue: (v as unknown as ManagedVenue | null) ?? null,
    role: (role as { role: string } | null)?.role ?? null,
    deposit: Number.isFinite(amount) ? amount : 5000,
  };
}

const BOOKING = "*, field:venue_fields(name), requester:profiles!bookings_requested_by_fkey(display_name)";

/** The bookings tab: requests waiting, deposits to give back, and a day's bookings. */
export async function loadVenueBookings(venueId: string, date: string) {
  const db = supabase();
  const nowIso = new Date().toISOString();
  const from = new Date(`${date}T00:00:00Z`);
  const [pending, refunds, day] = await Promise.all([
    db.from("bookings").select(BOOKING).eq("venue_id", venueId).eq("status", "requested").gt("expires_at", nowIso).order("starts_at"),
    db.from("bookings").select(BOOKING).eq("venue_id", venueId).eq("deposit_status", "refund_due").order("starts_at"),
    db
      .from("bookings")
      .select(BOOKING)
      .eq("venue_id", venueId)
      .or(`status.in.(confirmed,completed,no_show),and(status.eq.requested,deposit_status.not.is.null,expires_at.gt."${nowIso}")`)
      .gte("starts_at", new Date(from.getTime() - 86_400_000).toISOString())
      .lt("starts_at", new Date(from.getTime() + 2 * 86_400_000).toISOString())
      .order("starts_at"),
  ]);
  // A day in Baghdad (UTC+3).
  const sameDay = ((day.data ?? []) as StaffBooking[]).filter((b) => new Date(Date.parse(b.starts_at) + 3 * 3_600_000).toISOString().slice(0, 10) === date);
  const all = [...((pending.data ?? []) as StaffBooking[]), ...sameDay, ...((refunds.data ?? []) as StaffBooking[])];
  const { data: convs } = all.length ? await db.from("conversations").select("id, booking_id").in("booking_id", all.map((b) => b.id)) : { data: [] };
  return {
    pending: (pending.data ?? []) as StaffBooking[],
    refunds: (refunds.data ?? []) as StaffBooking[],
    day: sameDay,
    conversations: new Map(((convs ?? []) as { id: string; booking_id: string }[]).map((c) => [c.booking_id, c.id])),
  };
}

/** The last 30 days (the site's reports tab). */
export async function venueReport(venueId: string) {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data } = await supabase().from("bookings").select("status, kind, price_total, starts_at, ends_at").eq("venue_id", venueId).gte("starts_at", since);
  const rows = (data ?? []) as { status: string; kind: string; price_total: number; starts_at: string; ends_at: string }[];
  const count = (s: string) => rows.filter((r) => r.status === s).length;
  const played = rows.filter((r) => ["confirmed", "completed", "no_show"].includes(r.status) && r.kind !== "block");
  return {
    requests: rows.filter((r) => r.kind === "customer").length,
    confirmed: count("confirmed") + count("completed"),
    rejected: count("rejected") + count("expired"),
    cancelled: count("cancelled"),
    hours: Math.round(played.reduce((s, r) => s + (Date.parse(r.ends_at) - Date.parse(r.starts_at)) / 3_600_000, 0) * 10) / 10,
    noShowRate: played.length ? Math.round((count("no_show") / played.length) * 100) : 0,
    value: played.filter((r) => r.status !== "no_show").reduce((s, r) => s + r.price_total, 0),
  };
}

export interface VenueInput {
  name: string;
  city_id: string;
  area_id?: string;
  description?: string;
  address?: string;
  latitude?: number;
  longitude?: number;
  phone?: string;
  whatsapp?: string;
  facilities: string[];
}

/** Every owner action, as the site's server actions call them (the database checks each). */
export const venueActions = {
  create: (v: VenueInput) =>
    supabase().rpc("create_venue", { p_name: v.name, p_city_id: v.city_id, p_area_id: v.area_id, p_description: v.description, p_address: v.address, p_latitude: v.latitude, p_longitude: v.longitude, p_phone: v.phone, p_whatsapp: v.whatsapp, p_facilities: v.facilities }),
  update: (id: string, v: VenueInput, s: { auto_confirm: boolean; buffer_minutes: number; min_notice_minutes: number; max_advance_days: number; cancellation_deadline_hours: number; cancellation_policy?: string }) =>
    supabase().rpc("update_venue", {
      p_venue_id: id,
      p_name: v.name,
      p_city_id: v.city_id,
      p_area_id: v.area_id,
      p_description: v.description,
      p_address: v.address,
      p_latitude: v.latitude,
      p_longitude: v.longitude,
      p_phone: v.phone,
      p_whatsapp: v.whatsapp,
      p_facilities: v.facilities,
      // Bookings happen in the site and the app only.
      p_booking_mode: "platform",
      p_auto_confirm: s.auto_confirm,
      p_buffer_minutes: s.buffer_minutes,
      p_min_notice_minutes: s.min_notice_minutes,
      p_max_advance_days: s.max_advance_days,
      p_cancellation_deadline_hours: s.cancellation_deadline_hours,
      p_cancellation_policy: s.cancellation_policy,
    }),
  requestVerification: (id: string) => supabase().rpc("request_venue_verification", { p_venue_id: id }),
  upsertField: (venue: string, f: { id?: string; name: string; surface: string; formats: string[]; is_covered: boolean; has_lights: boolean; price_per_hour: number; is_active: boolean }) =>
    supabase().rpc("upsert_venue_field", { p_venue_id: venue, p_field_id: f.id ?? null, p_name: f.name, p_surface: f.surface, p_formats: f.formats, p_is_covered: f.is_covered, p_has_lights: f.has_lights, p_price_per_hour: f.price_per_hour, p_is_active: f.id ? f.is_active : true }),
  pricing: (field: string, rules: { weekdays: number[]; start_time: string; end_time: string; price_per_hour: number }[]) => supabase().rpc("set_field_pricing_rules", { p_field_id: field, p_rules: rules }),
  hours: (venue: string, hours: { weekday: number; opens: string; closes: string }[]) => supabase().rpc("set_venue_opening_hours", { p_venue_id: venue, p_hours: hours }),
  deposit: (venue: string, text: string) => supabase().rpc("set_venue_deposit_instructions", { p_venue_id: venue, p_instructions: text }),
  addStaff: (venue: string, user: string, role: "manager" | "staff") => supabase().rpc("add_venue_staff", { p_venue_id: venue, p_user_id: user, p_role: role }),
  removeStaff: (venue: string, user: string) => supabase().rpc("remove_venue_staff", { p_venue_id: venue, p_user_id: user }),
  // These two send WhatsApp messages: through the site, which sends them at once.
  decide: async (booking: string, approve: boolean, note?: string) => {
    const res = await siteApi("/api/app/booking", { op: "decide", booking_id: booking, approve, note: note || undefined }, true);
    return { error: res.error ? { code: res.error, message: res.error } : null };
  },
  cancel: async (booking: string, reason?: string) => {
    const res = await siteApi("/api/app/booking", { op: "cancel", booking_id: booking, reason: reason || undefined }, true);
    return { error: res.error ? { code: res.error, message: res.error } : null };
  },
  refunded: (booking: string) => supabase().rpc("mark_deposit_refunded", { p_booking_id: booking }),
  outcome: (booking: string, status: "completed" | "no_show") => supabase().rpc("mark_booking_outcome", { p_booking_id: booking, p_status: status }),
  manual: (field: string, v: { start: string; duration: number; kind: "manual" | "block"; customer_name?: string; note?: string; price?: number }) =>
    supabase().rpc("create_manual_booking", { p_field_id: field, p_start_local: v.start, p_duration_minutes: v.duration, p_kind: v.kind, p_customer_name: v.customer_name, p_note: v.note, p_price_total: v.price }),
};
