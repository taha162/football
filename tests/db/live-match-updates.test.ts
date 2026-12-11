import { describe, expect, it } from "vitest";
import { admin, asUser, createMatch, createUser, mosul, rpc } from "./helpers";

/** A match that changes says so on its private broadcast topics (0057). */

const allowed = async (actor: string | null, topic: string) =>
  (await asUser<{ ok: boolean }>(actor, "select private.live_topic_allowed($1) as ok", [topic]))[0].ok;

describe("live match updates", () => {
  it("a match's topic is open to whoever may see the match; a city's list to any member", async () => {
    const [organizer, player, stranger] = [await createUser("Live org"), await createUser("Live player"), await createUser("Live stranger")];
    const open = await createMatch(organizer);
    const hidden = await createMatch(organizer, { type: "private", extra: { p_visibility: "private" } });
    const city = await mosul();

    expect(await allowed(stranger, `match:${open}`)).toBe(true);
    expect(await allowed(organizer, `match:${hidden}`)).toBe(true);
    // A private match: only its own people.
    expect(await allowed(stranger, `match:${hidden}`)).toBe(false);

    expect(await allowed(player, `matches:${city}`)).toBe(true);
    // Only these shapes, and only for members.
    expect(await allowed(player, "matches:not-a-city")).toBe(false);
    expect(await allowed(player, `match:${open}x`)).toBe(false);
    expect(await allowed(player, `typing:${open}`)).toBe(false);
    // Signed out: refused, or not allowed.
    expect(await allowed(null, `match:${open}`).catch(() => false)).toBe(false);
  });

  it("changes go through whether or not realtime is there, and nobody but the database sends", async () => {
    const organizer = await createUser("Live org 2");
    const player = await createUser("Live player 2");
    const match = await createMatch(organizer);
    // Joining and leaving (the participants and the match's count) still work.
    await rpc(player, "join_match", { p_match_id: match });
    await rpc(player, "leave_match", { p_match_id: match });

    const realtime = await admin<{ present: boolean }>("select to_regclass('realtime.messages') is not null as present");
    if (realtime[0].present) {
      const policies = await admin<{ policyname: string; cmd: string }>(
        "select policyname, cmd from pg_policies where schemaname = 'realtime' and tablename = 'messages' and policyname like 'live_matches_%'",
      );
      // Receiving only: there is no policy to send on these topics.
      expect(policies).toEqual([{ policyname: "live_matches_receive", cmd: "SELECT" }]);
    }
  });
});
