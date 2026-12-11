import { describe, expect, it } from "vitest";
import { admin, asUser, createMatch, createUser, errorOf, rpc } from "./helpers";

/** Home banners, the new-version notice and match invite links (0058). */

describe("home banners", () => {
  it("only admins add, change, order and delete them; members see the active ones; at most ten", async () => {
    const boss = await createUser("Banner admin", { admin: true });
    const member = await createUser("Banner member");
    await admin("delete from public.home_banners");

    expect(await errorOf(rpc(member, "admin_add_home_banner", { p_image_path: "a.jpg" }))).toMatch(/forbidden|admin/);

    const first = await rpc<string>(boss, "admin_add_home_banner", { p_image_path: "a.jpg", p_link: "/venues/7c9e6679-7425-40de-944b-e07fc1f90ae7" });
    const second = await rpc<string>(boss, "admin_add_home_banner", { p_image_path: "b.jpg", p_link: "https://example.com/offer" });
    // A link is a page of the app or a web address, nothing else.
    expect(await errorOf(rpc(boss, "admin_add_home_banner", { p_image_path: "c.jpg", p_link: "javascript:alert(1)" }))).not.toBe("");

    await rpc(boss, "admin_update_home_banner", { p_id: first, p_link: null, p_is_active: false });
    let seen = await asUser<{ id: string }>(member, "select id from public.home_banners order by position");
    expect(seen.map((r) => r.id)).toEqual([second]);

    await rpc(boss, "admin_update_home_banner", { p_id: first, p_link: null, p_is_active: true });
    await rpc(boss, "admin_order_home_banners", { p_ids: [second, first] });
    seen = await asUser<{ id: string }>(member, "select id from public.home_banners order by position");
    expect(seen.map((r) => r.id)).toEqual([second, first]);

    // Members can't write them directly.
    await asUser(member, "delete from public.home_banners").catch(() => undefined);
    expect((await admin("select 1 from public.home_banners")).length).toBe(2);

    for (let i = 0; i < 8; i++) await rpc(boss, "admin_add_home_banner", { p_image_path: `x${i}.jpg` });
    expect(await errorOf(rpc(boss, "admin_add_home_banner", { p_image_path: "eleven.jpg" }))).toMatch(/banner_limit/);

    expect(await rpc<string>(boss, "admin_delete_home_banner", { p_id: second })).toBe("b.jpg");
    await admin("delete from public.home_banners");
  });
});

describe("the new-version notice", () => {
  it("is a public setting only admins write, with web addresses only", async () => {
    const boss = await createUser("Update admin", { admin: true });
    const member = await createUser("Update member");
    expect(await errorOf(rpc(member, "admin_set_app_update", { p_active: true, p_build: 9, p_title: "x", p_body: "", p_android_url: "", p_ios_url: "" }))).not.toBe("");
    expect(
      await errorOf(rpc(boss, "admin_set_app_update", { p_active: true, p_build: 9, p_title: "x", p_body: "", p_android_url: "ftp://x", p_ios_url: "" })),
    ).toMatch(/invalid_url/);
    await rpc(boss, "admin_set_app_update", {
      p_active: true,
      p_build: 42,
      p_title: "نسخة جديدة",
      p_body: "تحسينات",
      p_android_url: "https://example.com/app.apk",
      p_ios_url: "https://example.com/ios",
    });
    const [row] = await asUser<{ value: { active: boolean; build: number; title: string } }>(member, "select value from public.platform_settings where key = 'app.update'");
    expect(row.value).toMatchObject({ active: true, build: 42, title: "نسخة جديدة" });
    await rpc(boss, "admin_set_app_update", { p_active: false, p_build: 0, p_title: "", p_body: "", p_android_url: "", p_ios_url: "" });
  });
});

describe("a match's invite link", () => {
  it("only the organizer gets the code; opening it invites to a private match; a new code ends the old one", async () => {
    const organizer = await createUser("Link org");
    const friend = await createUser("Link friend");
    const other = await createUser("Link other");
    const match = await createMatch(organizer, { type: "private", joinPolicy: "invite_only", extra: { p_visibility: "private" } });

    expect(await errorOf(rpc(friend, "match_invite_code", { p_match_id: match }))).toMatch(/forbidden/);
    const code = await rpc<string>(organizer, "match_invite_code", { p_match_id: match });
    expect(code).toMatch(/^[0-9a-f]{32}$/);
    // The same code until it is made again.
    expect(await rpc<string>(organizer, "match_invite_code", { p_match_id: match })).toBe(code);
    // Nobody reads the codes directly.
    expect(await asUser(friend, "select * from public.match_invite_links")).toHaveLength(0);

    expect(await asUser(friend, "select 1 from public.matches where id = $1", [match])).toHaveLength(0);
    expect(await errorOf(rpc(friend, "accept_match_invite_link", { p_match_id: match, p_code: "0".repeat(32) }))).toMatch(/invite_link_invalid/);
    expect(await rpc<string>(friend, "accept_match_invite_link", { p_match_id: match, p_code: code })).toBe("invited");
    // Invited: they see the match and can join as anyone invited.
    expect(await asUser(friend, "select 1 from public.matches where id = $1", [match])).toHaveLength(1);
    const [inv] = await admin<{ id: string }>("select id from public.match_invitations where match_id = $1 and invitee_id = $2 and status = 'pending'", [match, friend]);
    await rpc(friend, "respond_match_invitation", { p_invitation_id: inv.id, p_accept: true });
    expect(await rpc<string>(friend, "accept_match_invite_link", { p_match_id: match, p_code: code })).toBe("member");

    const fresh = await rpc<string>(organizer, "match_invite_code", { p_match_id: match, p_reset: true });
    expect(fresh).not.toBe(code);
    expect(await errorOf(rpc(other, "accept_match_invite_link", { p_match_id: match, p_code: code }))).toMatch(/invite_link_invalid/);
    expect(await rpc<string>(other, "accept_match_invite_link", { p_match_id: match, p_code: fresh })).toBe("invited");
  });
});
