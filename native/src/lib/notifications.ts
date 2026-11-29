import { formatDateTime } from "./format";
import { screenFor } from "./push";
import { has, st } from "./texts";

/** The site's notification links (src/lib/notifications.ts), so a notification opens the same place here. */
type Payload = Record<string, unknown>;
const str = (v: unknown) => (typeof v === "string" ? v : "");
const VENUE_STAFF_BOOKING_TYPES = new Set(["booking_requested", "booking_new_confirmed", "booking_awaiting_deposit", "booking_deposit_reported", "booking_deposit_refund_due"]);

export function notificationHref(type: string, p: Payload): string {
  if (type === "friend_request" || type === "friend_accepted") return "/friends";
  if (type === "phone_changed" || type === "email_changed") return "/settings";
  if (p.match_id) return `/matches/${str(p.match_id)}`;
  if (p.conversation_id) return `/messages/${str(p.conversation_id)}`;
  if (p.tournament_id) return `/tournaments/${str(p.tournament_id)}`;
  if (type.startsWith("booking")) {
    return VENUE_STAFF_BOOKING_TYPES.has(type) || (type === "booking_cancelled" && p.by === "customer") ? `/manage/venues/${str(p.venue_id)}` : "/my/bookings";
  }
  if (type.startsWith("challenge")) return "/opponents";
  if (type === "team_join_request" || type === "recruitment_response") return `/teams/${str(p.team_id)}/manage`;
  if (p.team_id) return `/teams/${str(p.team_id)}`;
  if (type === "venue_verification" || type === "venue_staff_added") return `/manage/venues/${str(p.venue_id)}`;
  if (type === "review_received") return "/profile";
  if (type === "security_alert") return "/admin/audit";
  return "/notifications";
}

/** The screen in the app a notification opens. */
export const notificationScreen = (type: string, p: Payload) => screenFor(notificationHref(type, p)) ?? "/notifications";

/** Its words, from the site's texts with its payload filled in. */
export function notificationText(type: string, p: Payload): string {
  const args: Record<string, string | number> = {};
  for (const [k, v] of Object.entries(p)) {
    if (typeof v === "number") args[k] = v;
    else if (typeof v === "boolean") args[k] = v ? "yes" : "no";
    else if (typeof v === "string") args[k] = k.endsWith("_at") ? formatDateTime(v) : v;
  }
  return st(has(`notifications.${type}`) ? `notifications.${type}` : "notifications.generic", args);
}
