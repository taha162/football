import { describe, expect, it } from "vitest";
import { admin, asUser, createUser, localTime, mosul, rpc } from "./helpers";

/** Each venue keeps how often it is booked, for the list's order (0056). */

async function venue(): Promise<{ owner: string; venue: string; field: string }> {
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
    p_hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "06:00", closes: "06:00" })),
  });
  return { owner, venue, field };
}

const count = async (venueId: string) =>
  (await admin<{ bookings_count: number }>("select bookings_count from public.venues where id = $1", [venueId]))[0].bookings_count;

describe("a venue's booking count", () => {
  it("counts bookings that take place, not blocked time, and follows their status", async () => {
    const fx = await venue();
    expect(await count(fx.venue)).toBe(0);

    const booked = await rpc<string>(fx.owner, "create_manual_booking", {
      p_field_id: fx.field,
      p_start_local: localTime(3),
      p_duration_minutes: 60,
      p_kind: "manual",
    });
    expect(await count(fx.venue)).toBe(1);

    // Time the venue blocked isn't a booking.
    await rpc(fx.owner, "create_manual_booking", {
      p_field_id: fx.field,
      p_start_local: localTime(3, 22),
      p_duration_minutes: 60,
      p_kind: "block",
    });
    expect(await count(fx.venue)).toBe(1);

    // Played: still counted once; cancelled: no longer.
    await admin("update public.bookings set status = 'completed' where id = $1", [booked]);
    expect(await count(fx.venue)).toBe(1);
    await admin("update public.bookings set status = 'cancelled' where id = $1", [booked]);
    expect(await count(fx.venue)).toBe(0);
  });

  it("can't be set by the venue's owner", async () => {
    const fx = await venue();
    // No update policy on venues: refused or no row changed.
    await asUser(fx.owner, "update public.venues set bookings_count = 1000 where id = $1", [fx.venue]).catch(() => undefined);
    expect(await count(fx.venue)).toBe(0);
  });
});
