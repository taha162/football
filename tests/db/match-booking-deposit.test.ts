import { describe, expect, it } from "vitest";
import { admin, createMatch, createUser, getMatch, localTime, localTimeInHours, mosul, notificationsOf, rpc } from "./helpers";

/** A match at a venue books it, the deposit falls due when it fills (or 6 hours before), unpaid it cancels (0055). */

/** Open all day; the one minute it turns over (cut, local hour) is where no test match lies. */
async function venue(cut = 6): Promise<{ owner: string; venue: string; field: string }> {
  const owner = await createUser("Owner");
  const venue = await rpc<string>(owner, "create_venue", { p_name: `Pitch ${owner.slice(0, 5)}`, p_city_id: await mosul() });
  const field = await rpc<string>(owner, "upsert_venue_field", {
    p_venue_id: venue,
    p_field_id: null,
    p_name: "Field 1",
    p_surface: "artificial_turf",
    p_formats: "{5v5}",
    p_is_covered: false,
    p_has_lights: true,
    p_price_per_hour: 30_000,
  });
  await rpc(owner, "set_venue_opening_hours", {
    p_venue_id: venue,
    p_hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: `${String(cut).padStart(2, "0")}:00`, closes: `${String(cut).padStart(2, "0")}:00` })),
  });
  const moderator = await createUser("Mod", { admin: true });
  await rpc(moderator, "admin_set_venue_verification", { p_venue_id: venue, p_status: "verified" });
  const [v] = await admin<Record<string, unknown>>("select * from public.venues where id = $1", [venue]);
  await rpc(owner, "update_venue", {
    p_venue_id: venue,
    p_name: v.name,
    p_city_id: v.city_id,
    p_booking_mode: "platform",
    p_auto_confirm: false,
    p_buffer_minutes: 0,
    p_min_notice_minutes: 0,
    p_cancellation_deadline_hours: 12,
  });
  return { owner, venue, field };
}

const booking = async (matchId: string) =>
  (
    await admin<{ id: string; status: string; for_match: boolean; deposit_status: string | null; expires_at: Date | null; starts_at: Date }>(
      "select b.id, b.status, b.for_match, b.deposit_status, b.expires_at, b.starts_at from public.bookings b join public.matches m on m.booking_id = b.id where m.id = $1",
      [matchId],
    )
  )[0];

describe("a match at a venue", () => {
  it("sends the venue a request without a deposit; the deposit falls due when it fills; unpaid, the match is cancelled", async () => {
    const fx = await venue();
    const organizer = await createUser("Organizer");
    const [a, b] = [await createUser("A"), await createUser("B")];
    const match = await createMatch(organizer, { total: 2, extra: { p_venue_id: fx.venue, p_field_id: fx.field, p_start_local: localTime(2) } });

    await rpc(organizer, "request_match_booking", { p_match_id: match });
    let bk = await booking(match);
    expect(bk).toMatchObject({ status: "requested", for_match: true, deposit_status: "pending" });
    // Held until the match starts: no deposit yet.
    expect(bk.expires_at?.getTime()).toBe(bk.starts_at.getTime());
    expect((await notificationsOf(fx.owner, "booking_requested")).length).toBe(1);
    expect(await notificationsOf(organizer, "booking_deposit_due")).toEqual([]);
    // Asked again (a retry): the same booking.
    await rpc(organizer, "request_match_booking", { p_match_id: match });
    expect((await admin("select 1 from public.bookings where match_id = $1", [match])).length).toBe(1);
    // Someone else can't.
    await expect(rpc(a, "request_match_booking", { p_match_id: match })).rejects.toThrow(/forbidden/);

    await rpc(a, "join_match", { p_match_id: match });
    await rpc(b, "join_match", { p_match_id: match });
    expect((await getMatch(match)).status).toBe("full");
    bk = await booking(match);
    // Due 12 hours before the start.
    expect(Math.abs((bk.expires_at?.getTime() ?? 0) - (bk.starts_at.getTime() - 12 * 3600_000))).toBeLessThan(60_000);
    const [due] = await notificationsOf(organizer, "booking_deposit_due");
    expect(due.payload).toMatchObject({ match_id: match, booking_id: bk.id });

    // The deadline passes, unpaid.
    await admin("update public.bookings set expires_at = now() - interval '1 minute' where id = $1", [bk.id]);
    await admin("select public.run_scheduled_jobs()");
    expect((await booking(match)).status).toBe("expired");
    expect((await getMatch(match)).status).toBe("cancelled");
    expect((await notificationsOf(a, "match_cancelled")).length).toBe(1);
    expect((await notificationsOf(organizer, "match_cancelled")).length).toBe(1);
  });

  it("6 hours before, a match that didn't fill is asked for the deposit within the hour", async () => {
    // The local hour 5 hours from now, and the venue turning over half a day from it.
    const soonHour = Number(localTimeInHours(5).slice(11, 13));
    const fx = await venue((soonHour + 12) % 24);
    const organizer = await createUser("Organizer");
    // Starting in 5 hours: due at once.
    const soon = await createMatch(organizer, { total: 10, extra: { p_venue_id: fx.venue, p_field_id: fx.field, p_start_local: localTimeInHours(5) } });
    await rpc(organizer, "request_match_booking", { p_match_id: soon });
    const near = await booking(soon);
    expect((near.expires_at?.getTime() ?? 0) - Date.now()).toBeLessThan(61 * 60_000);
    expect((await notificationsOf(organizer, "booking_deposit_due")).length).toBe(1);

    // Two days away: nothing due, until the scheduled job finds it 6 hours away.
    const later = await createMatch(organizer, { total: 10, extra: { p_venue_id: fx.venue, p_field_id: fx.field, p_start_local: localTime(2, soonHour) } });
    await rpc(organizer, "request_match_booking", { p_match_id: later });
    const bk = await booking(later);
    expect(bk.expires_at?.getTime()).toBe(bk.starts_at.getTime());
    await admin("update public.matches set starts_at = now() + interval '5 hours', ends_at = now() + interval '6 hours 30 minutes' where id = $1", [later]);
    await admin("update public.bookings set expires_at = now() + interval '5 hours' where id = $1", [bk.id]);
    const ran = (await admin<{ r: { deposit_due: number } }>("select public.match_deposit_jobs() as r"))[0].r;
    expect(ran.deposit_due).toBeGreaterThanOrEqual(1);
    expect(((await booking(later)).expires_at?.getTime() ?? 0) - Date.now()).toBeLessThan(61 * 60_000);
  });
});
