import { describe, expect, it } from "vitest";
import { admin, asUser, createMatch, createUser, rpc } from "./helpers";

/**
 * Migration 0061: «وصلت» ticks in one-to-one chats (each member may see when
 * the other's app last received the conversation), the test notification in
 * the app's settings, and the indexes behind the people search.
 */
describe("chat: delivered ticks, test notification, people search", () => {
  it("the receiver's app marks a direct chat delivered once, and only the two members see it", async () => {
    const [a, b, stranger] = [await createUser("Ticks A"), await createUser("Ticks B"), await createUser("Ticks stranger")];
    const conv = await rpc<string>(a, "start_direct_conversation", { p_user_id: b });
    await rpc(a, "send_message", { p_conversation_id: conv, p_body: "hi" });

    expect(await rpc<number>(b, "mark_conversations_delivered")).toBe(1);
    // Nothing new since: nothing to mark.
    expect(await rpc<number>(b, "mark_conversations_delivered")).toBe(0);

    const theirs = await asUser<{ last_delivered_at: Date }>(
      a,
      "select last_delivered_at from public.conversation_deliveries where conversation_id = $1 and user_id = $2",
      [conv, b],
    );
    expect(theirs).toHaveLength(1);
    expect(theirs[0].last_delivered_at).toBeInstanceOf(Date);
    expect(await asUser(stranger, "select 1 from public.conversation_deliveries where conversation_id = $1", [conv])).toEqual([]);
    // A visitor who is not signed in may not read the table at all.
    await expect(asUser(null, "select 1 from public.conversation_deliveries where conversation_id = $1", [conv])).rejects.toThrow(/permission denied/);

    // Nobody writes the table directly: only the function does, for the caller.
    await expect(
      asUser(stranger, "insert into public.conversation_deliveries (conversation_id, user_id, last_delivered_at) values ($1, $2, now())", [conv, b]),
    ).rejects.toThrow();
  });

  it("group chats are not marked", async () => {
    const organizer = await createUser("Ticks org");
    const match = await createMatch(organizer);
    const player = await createUser("Ticks player");
    await rpc(player, "join_match", { p_match_id: match });
    const conv = await rpc<string>(player, "entity_conversation_id", { p_kind: "match", p_entity_id: match });
    await rpc(organizer, "send_message", { p_conversation_id: conv, p_body: "kick-off at 8" });
    await rpc(player, "mark_conversations_delivered");
    expect(await admin("select 1 from public.conversation_deliveries where conversation_id = $1", [conv])).toEqual([]);
  });

  it("a test notification goes to the caller only, at most once every 30 seconds", async () => {
    const me = await createUser("Push tester");
    await rpc(me, "send_test_notification");
    const rows = await admin<{ user_id: string }>("select user_id from public.notifications where type = 'push_test' and user_id = $1", [me]);
    expect(rows).toHaveLength(1);
    await expect(rpc(me, "send_test_notification")).rejects.toThrow(/rate_limited/);
    await expect(asUser(null, "select public.send_test_notification()")).rejects.toThrow();
  });

  it("deliveries reach the chat live, and the people search has its indexes", async () => {
    const published = await admin(
      "select 1 from pg_publication_tables where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_deliveries'",
    );
    expect(published).toHaveLength(1);
    const indexes = await admin<{ indexdef: string }>(
      "select indexdef from pg_indexes where schemaname = 'public' and tablename = 'profiles' and indexdef ilike '%gin_trgm_ops%'",
    );
    expect(indexes.length).toBeGreaterThanOrEqual(2);
  });
});
