import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";
import { admin, asUser, createUser, errorOf, rpc } from "./helpers";

/**
 * Migration 0062: the database wakes the site itself, with a token it makes
 * (no secret copied by hand), and admins notify every member at once.
 */
const token = () => `tok_${randomUUID().replace(/-/g, "")}${randomUUID().replace(/-/g, "")}`;
const ENDPOINT = "https://127.0.0.1:9/api/push";

describe("the site's wake-up and notifications to everyone", () => {
  afterAll(async () => {
    await admin("update private.push_wakeup set endpoint = null");
  });

  it("only the site's server key registers its address, and learns the token the database made", async () => {
    const member = await createUser("Not the site");
    expect(await errorOf(rpc(member, "push_wakeup_register", { p_endpoint: ENDPOINT }))).toMatch(/permission denied/);
    expect(await errorOf(rpc(member, "push_wakeup_token"))).toMatch(/permission denied/);
    expect(await errorOf(rpc(null, "push_wakeup_register", { p_endpoint: ENDPOINT }))).toMatch(/permission denied/);
    expect(await errorOf(admin("select public.push_wakeup_register('http://example.com/api/push')"))).toMatch(/invalid_endpoint/);
    expect(await errorOf(admin("select public.push_wakeup_register('https://example.com/elsewhere')"))).toMatch(/invalid_endpoint/);
    const [{ t }] = await admin<{ t: string }>("select public.push_wakeup_register($1) as t", [ENDPOINT]);
    expect(t).toMatch(/^[0-9a-f]{64}$/);
    // The same token every time: the site's instances all agree.
    expect(await admin("select public.push_wakeup_token() as t")).toEqual([{ t }]);
    expect(await admin("select public.push_wakeup_register($1) as t", [ENDPOINT])).toEqual([{ t }]);
  });

  it("something queued for a phone wakes the site at its registered address, with the token", async () => {
    await admin("delete from vault.secrets where name in ('push_endpoint', 'push_secret')");
    const [{ t }] = await admin<{ t: string }>("select public.push_wakeup_register($1) as t", [ENDPOINT]);
    const me = await createUser("Woken by token");
    await rpc(me, "register_push_device", { p_token: token(), p_platform: "android" });
    const [{ before }] = await admin<{ before: string }>("select coalesce(max(id), 0)::text as before from net.http_request_queue");
    await admin("insert into public.notifications (user_id, type, payload) values ($1, 'friend_accepted', '{}')", [me]);
    const queued = await admin<{ url: string; headers: Record<string, string> }>("select url, headers from net.http_request_queue where id > $1", [before]);
    const answered = await admin("select id from net._http_response where id > $1", [before]);
    expect(queued.length + answered.length).toBeGreaterThan(0);
    for (const c of queued) expect(c).toMatchObject({ url: ENDPOINT, headers: { "X-Push-Token": t } });
    // The site asks for another round only while something waits.
    await admin("select public.push_wake_again()");
    expect(await errorOf(rpc(me, "push_wake_again"))).toMatch(/permission denied/);
  });

  it("an admin notifies every active member, in the bell and on their phones; members can't", async () => {
    // The 30-second guard below counts every earlier test run's broadcast too.
    await admin("delete from public.broadcasts");
    const boss = await createUser("Broadcaster", { admin: true });
    const [withPhone, without, suspended] = [await createUser("Gets it on the phone"), await createUser("Gets it in the bell"), await createUser("Suspended")];
    await rpc(withPhone, "register_push_device", { p_token: token(), p_platform: "android" });
    await admin("update public.profiles set status = 'suspended' where id = $1", [suspended]);
    const send = (actor: string, title: string, body: string, image: string | null = null, link: string | null = null) =>
      rpc<number>({ id: actor, aal: "aal2" }, "admin_send_broadcast", { p_title: title, p_body: body, p_image_path: image, p_link: link });

    expect(await errorOf(send(without, "مرحبا", "نص"))).toMatch(/forbidden/);
    expect(await errorOf(send(boss, " ", "نص"))).toMatch(/invalid_broadcast/);
    expect(await errorOf(send(boss, "عنوان", "نص", "../../secret"))).toMatch(/invalid_broadcast/);
    expect(await errorOf(send(boss, "عنوان", "نص", "a/./b.webp"))).toMatch(/invalid_broadcast/);
    expect(await errorOf(send(boss, "عنوان", "نص", null, "javascript:alert(1)"))).toMatch(/invalid_link/);
    expect(await errorOf(send(boss, "عنوان", "نص", null, "//evil.example/x"))).toMatch(/invalid_link/);

    const sent = await send(boss, "بطولة الشتاء", "سجّل فريقك قبل الخميس", "b/cover.webp", "/tournaments");
    // Everyone active then (other test files add members meanwhile): one bell notification each.
    const [{ id: broadcastId }] = await admin<{ id: string }>("select id from public.broadcasts order by created_at desc limit 1");
    const [{ bells }] = await admin<{ bells: number }>("select count(*)::int as bells from public.notifications where dedupe_key = $1", [`broadcast:${broadcastId}`]);
    expect(sent).toBe(bells);
    expect(sent).toBeGreaterThanOrEqual(3);
    const bell = await admin<{ payload: Record<string, string> }>("select payload from public.notifications where user_id = $1 and type = 'broadcast'", [without]);
    expect(bell).toHaveLength(1);
    expect(bell[0].payload).toMatchObject({ title: "بطولة الشتاء", body: "سجّل فريقك قبل الخميس", image: "b/cover.webp", link: "/tournaments" });
    expect(await admin("select 1 from public.notifications where user_id = $1 and type = 'broadcast'", [suspended])).toEqual([]);
    // On the phone too: queued for the member with a phone.
    const queued = await admin<{ kind: string }>(
      "select o.kind from private.push_outbox o join public.notifications n on n.id::text = o.ref where n.user_id = $1 and n.type = 'broadcast'",
      [withPhone],
    );
    expect(queued).toEqual([{ kind: "notification" }]);

    // A second one at once (a double tap) isn't sent.
    expect(await errorOf(send(boss, "بطولة الشتاء", "مرة ثانية"))).toMatch(/rate_limited/);
    // What was sent, to how many: admins only.
    const [row] = await asUser<{ recipients: number; created_by: string }>({ id: boss, aal: "aal2" }, "select recipients, created_by from public.broadcasts order by created_at desc limit 1");
    expect(row).toEqual({ recipients: sent, created_by: boss });
    expect(await asUser(without, "select 1 from public.broadcasts")).toEqual([]);
    expect(await errorOf(asUser(null, "select 1 from public.broadcasts"))).toMatch(/permission denied/);
    expect(await admin("select 1 from public.audit_logs where action = 'broadcast.sent' and actor_id = $1", [boss])).toHaveLength(1);
  });
});
