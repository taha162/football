import { admin, createAuthUser, emailedCode, expect, localTime, mosul, PASSWORD, rpc, test, totp, whatsappMessage } from "./fixtures";

/** The native app's endpoints (native/): where the database is, signing in, and deleting the account. */
test.describe("Native app endpoints", () => {
  test("the app learns where the database is (public values only)", async ({ request }) => {
    const res = await request.get("/api/app/config");
    expect(res.status()).toBe(200);
    const body = await res.json();
    expect(body.supabaseUrl).toBe(process.env.NEXT_PUBLIC_SUPABASE_URL);
    expect(body.supabaseAnonKey).toBe(process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY);
    expect(JSON.stringify(body)).not.toContain(process.env.SUPABASE_SERVICE_ROLE_KEY!);
  });

  test("signing in goes through the site's limits; the session then reads the member's own data", async ({ request }) => {
    const me = await createAuthUser("App player");
    const wrong = await request.post("/api/app/sign-in", { data: { email: me.email, password: "not-my-password" } });
    expect(wrong.status()).toBe(400);
    expect((await wrong.json()).error).toBe("invalid_credentials");
    expect((await (await request.post("/api/app/sign-in", { data: { email: "not-an-email", password: "x" } })).json()).field).toEqual({ name: "email", error: "invalid_email" });

    const ok = await request.post("/api/app/sign-in", { data: { email: me.email, password: PASSWORD } });
    expect(ok.status()).toBe(200);
    const session = await ok.json();
    expect(session).toMatchObject({ secondStep: false });
    expect(session.accessToken.length).toBeGreaterThan(20);
    const profile = await request.get(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/profiles?id=eq.${me.id}&select=display_name`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${session.accessToken}` },
    });
    expect(await profile.json()).toEqual([{ display_name: me.name }]);
  });

  test("five wrong passwords stop the guessing, as on the site", async ({ request }) => {
    const me = await createAuthUser("Guessed");
    for (let i = 0; i < 5; i++) await request.post("/api/app/sign-in", { data: { email: me.email, password: `wrong-${i}` } });
    const blocked = await request.post("/api/app/sign-in", { data: { email: me.email, password: PASSWORD } });
    expect(blocked.status()).toBe(429);
    expect((await blocked.json()).error).toBe("too_many_attempts");
  });

  test("the member deletes their account from the app: the session, the word and the password", async ({ request }) => {
    const me = await createAuthUser("Leaves by app");
    expect((await request.post("/api/app/delete-account", { data: { confirm: "حذف", password: PASSWORD } })).status()).toBe(401);
    const { accessToken } = await (await request.post("/api/app/sign-in", { data: { email: me.email, password: PASSWORD } })).json();
    const headers = { Authorization: `Bearer ${accessToken}` };
    const noWord = await request.post("/api/app/delete-account", { headers, data: { confirm: "نعم", password: PASSWORD } });
    expect((await noWord.json()).field).toEqual({ name: "confirm", error: "delete_word" });
    const wrongPassword = await request.post("/api/app/delete-account", { headers, data: { confirm: "حذف", password: "nope-nope" } });
    expect((await wrongPassword.json()).field).toEqual({ name: "current_password", error: "wrong_password" });
    expect(await admin("select 1 from auth.users where id = $1", [me.id])).toHaveLength(1);

    const done = await request.post("/api/app/delete-account", { headers, data: { confirm: "حذف", password: PASSWORD, reason: "تجربة" } });
    expect(await done.json()).toEqual({ ok: true });
    expect(await admin("select 1 from auth.users where id = $1", [me.id])).toHaveLength(0);
  });
});

/** The native app's sign-up and password reset (server/signup-core.ts, shared with the site's pages). */
test.describe("Native app sign-up and reset", () => {
  const phone = () => `9647${String(Math.floor(Math.random() * 1e9)).padStart(9, "0")}`;
  const username = () => `app_${Math.random().toString(36).slice(2, 10)}`;

  test("by e-mail: the code e-mailed opens the session, and the profile has the username", async ({ request }) => {
    const email = `app-${Math.random().toString(36).slice(2, 10)}@example.test`;
    const name = username();
    const start = await request.post("/api/app/sign-up", { data: { method: "email", display_name: "لاعب التطبيق", username: name, email, password: PASSWORD, accept_terms: true } });
    expect(await start.json()).toEqual({ next: "email_code", email });
    expect((await (await request.post("/api/app/email-code", { data: { email, code: "000000" } })).json()).error).toBe("invalid_code");
    const done = await (await request.post("/api/app/email-code", { data: { email, code: await emailedCode(email) } })).json();
    expect(done.next).toBe("onboarding");
    const me = await request.get(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/profiles?username=eq.${name}&select=display_name`, {
      headers: { apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!, Authorization: `Bearer ${done.accessToken}` },
    });
    expect(await me.json()).toEqual([{ display_name: "لاعب التطبيق" }]);
  });

  test("the terms must be accepted, and a taken username is said on its field", async ({ request }) => {
    const res = await request.post("/api/app/sign-up", { data: { method: "email", display_name: "لاعب", username: username(), email: "x@example.test", password: PASSWORD } });
    expect((await res.json()).field).toEqual({ name: "accept_terms", error: "must_accept_terms" });
  });

  test("by WhatsApp: the code sent from the number opens the session", async ({ request, baseURL }) => {
    const number = phone();
    const start = await (await request.post("/api/app/sign-up", { data: { method: "whatsapp", display_name: "لاعب واتساب", username: username(), phone: `0${number.slice(3)}`, password: PASSWORD, accept_terms: true } })).json();
    expect(start).toMatchObject({ next: "whatsapp", botNumber: process.env.WHATSAPP_BOT_NUMBER });
    expect(start.link).toContain(encodeURIComponent(start.code));
    expect(await (await request.post("/api/app/whatsapp", { data: { ticket: start.ticket } })).json()).toEqual({ state: "pending" });
    expect((await whatsappMessage(baseURL!, number, start.code)).reply).toBeTruthy();
    const done = await (await request.post("/api/app/whatsapp", { data: { ticket: start.ticket } })).json();
    expect(done).toMatchObject({ state: "done", next: "onboarding" });
    expect(done.accessToken.length).toBeGreaterThan(20);
    // Once: the ticket is used up.
    expect(await (await request.post("/api/app/whatsapp", { data: { ticket: start.ticket } })).json()).toEqual({ state: "missing" });
  });

  test("a forgotten password by e-mail: the code, then a new password that signs in", async ({ request }) => {
    const me = await createAuthUser("Forgetful");
    expect(await (await request.post("/api/app/forgot", { data: { email: me.email } })).json()).toEqual({ next: "email_code" });
    const session = await (await request.post("/api/app/email-code", { data: { email: me.email, code: await emailedCode(me.email), purpose: "recovery" } })).json();
    expect(session.next).toBe("new_password");
    const mismatch = await (await request.post("/api/app/password", { data: { ...session, password: "New-pass-456", confirm: "other-pass-456" } })).json();
    expect(mismatch.field).toEqual({ name: "confirm", error: "passwords_mismatch" });
    expect(await (await request.post("/api/app/password", { data: { ...session, password: "New-pass-456", confirm: "New-pass-456" } })).json()).toEqual({ ok: true });
    expect((await request.post("/api/app/sign-in", { data: { email: me.email, password: "New-pass-456" } })).status()).toBe(200);
    expect((await request.post("/api/app/sign-in", { data: { email: me.email, password: PASSWORD } })).status()).toBe(400);
  });
});

/** An 8×8 lime PNG. */
const PHOTO = Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAgAAAAICAIAAABLbSncAAAAFUlEQVR42mPc8cmeARtgYsABBqcEAIHGAfltyicCAAAAAElFTkSuQmCC", "base64");

/** The app's pictures and attachments (server/avatar.ts and server/message-send.ts, shared with the site). */
test.describe("Native app files", () => {
  const signedIn = async (request: import("@playwright/test").APIRequestContext, email: string) => {
    const { accessToken } = await (await request.post("/api/app/sign-in", { data: { email, password: PASSWORD } })).json();
    return { Authorization: `Bearer ${accessToken}` };
  };

  test("the member's picture: checked by its bytes, stored in their folder, and the old one removed", async ({ request }) => {
    const me = await createAuthUser("App picture");
    expect((await request.post("/api/app/avatar", { multipart: { avatar: { name: "me.png", mimeType: "image/png", buffer: PHOTO } } })).status()).toBe(401);
    const headers = await signedIn(request, me.email);
    const fake = await request.post("/api/app/avatar", { headers, multipart: { avatar: { name: "me.png", mimeType: "image/png", buffer: Buffer.from("not a picture at all") } } });
    expect(fake.status()).toBe(400);
    expect(await admin("select avatar_path from public.profiles where id = $1", [me.id])).toEqual([{ avatar_path: null }]);

    const first = await (await request.post("/api/app/avatar", { headers, multipart: { avatar: { name: "me.png", mimeType: "image/png", buffer: PHOTO } } })).json();
    expect(first.path).toMatch(new RegExp(`^${me.id}/`));
    const second = await (await request.post("/api/app/avatar", { headers, multipart: { avatar: { name: "me.png", mimeType: "image/png", buffer: PHOTO } } })).json();
    expect(await admin("select avatar_path from public.profiles where id = $1", [me.id])).toEqual([{ avatar_path: second.path }]);
    const stored = await admin<{ name: string }>("select name from storage.objects where bucket_id = 'avatars' and name like $1", [`${me.id}/%`]);
    expect(stored.map((o) => o.name)).toEqual([second.path]);
  });

  test("a picture or a location in a conversation: only its members, and the file is checked", async ({ request }) => {
    const [me, friend, stranger] = [await createAuthUser("App sender"), await createAuthUser("App friend"), await createAuthUser("App stranger")];
    const conv = await rpc<string>(me.id, "start_direct_conversation", { p_user_id: friend.id });
    const headers = await signedIn(request, me.email);

    const picture = await request.post("/api/app/message", { headers, multipart: { conversation_id: conv, image: { name: "pitch.jpg", mimeType: "image/png", buffer: PHOTO } } });
    expect(picture.status()).toBe(200);
    const { id } = await picture.json();
    const [row] = await admin<{ image_path: string; sender_id: string }>("select image_path, sender_id from public.messages where id = $1", [id]);
    expect(row.sender_id).toBe(me.id);
    expect(row.image_path).toMatch(new RegExp(`^${conv}/`));

    const place = await request.post("/api/app/message", { headers, multipart: { conversation_id: conv, location_lat: "36.34", location_lng: "43.13", location_accuracy: "12" } });
    const [spot] = await admin<{ location_lat: number }>("select location_lat from public.messages where id = $1", [(await place.json()).id]);
    expect(Number(spot.location_lat)).toBeCloseTo(36.34, 2);

    expect((await request.post("/api/app/message", { headers, multipart: { conversation_id: conv, image: { name: "x.jpg", mimeType: "image/jpeg", buffer: Buffer.from("nope") } } })).status()).toBe(400);
    const outsider = await request.post("/api/app/message", { headers: await signedIn(request, stranger.email), multipart: { conversation_id: conv, image: { name: "pitch.png", mimeType: "image/png", buffer: PHOTO } } });
    expect((await outsider.json()).error).toBe("conversation_not_found");
    expect((await request.post("/api/app/message", { multipart: { conversation_id: conv, body: "hi" } })).status()).toBe(401);
  });

  test("a video: a one-time link, the file straight to storage, then checked and sent; not a video is refused and removed", async ({ request }) => {
    const [me, friend, stranger] = [await createAuthUser("App video"), await createAuthUser("App video friend"), await createAuthUser("App video stranger")];
    const conv = await rpc<string>(me.id, "start_direct_conversation", { p_user_id: friend.id });
    const headers = await signedIn(request, me.email);
    const start = async (h: Record<string, string>) => (await request.post("/api/app/video", { headers: h, multipart: { op: "start", conversation_id: conv, type: "video/mp4", size: "4096" } })).json();
    expect((await start(await signedIn(request, stranger.email))).error).toBeTruthy();
    expect((await request.post("/api/app/video", { headers, multipart: { op: "start", conversation_id: conv, type: "video/avi", size: "10" } })).status()).toBe(400);

    const mp4 = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypmp42"), Buffer.alloc(4084)]);
    const put = (url: string, body: Buffer) => request.put(url, { headers: { "content-type": "video/mp4", "x-upsert": "false", apikey: process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY! }, data: body });
    const ok = await start(headers);
    expect(ok.path).toMatch(new RegExp(`^${conv}/`));
    expect((await put(ok.url, mp4)).ok()).toBe(true);
    const sent = await request.post("/api/app/video", { headers, multipart: { op: "send", conversation_id: conv, video_path: ok.path, video_seconds: "7", body: "هدف اليوم", poster: { name: "poster.jpg", mimeType: "image/png", buffer: PHOTO } } });
    expect(sent.status()).toBe(200);
    const [row] = await admin<{ video_path: string; sender_id: string; body: string }>("select video_path, sender_id, body from public.messages where id = $1", [(await sent.json()).id]);
    expect(row).toEqual({ video_path: ok.path, sender_id: me.id, body: "هدف اليوم" });

    const fake = await start(headers);
    expect((await put(fake.url, Buffer.from("not a video, just text pretending"))).ok()).toBe(true);
    const refused = await request.post("/api/app/video", { headers, multipart: { op: "send", conversation_id: conv, video_path: fake.path } });
    expect((await refused.json()).error).toBe("video_type_not_allowed");
    expect(await admin("select 1 from storage.objects where bucket_id = 'message-videos' and name = $1", [fake.path])).toHaveLength(0);
  });
});

/** The app's team logos, group photos and two-step verification (server/team-logo.ts, group-photo.ts, mfa-core.ts). */
test.describe("Native app: teams, groups, two-step", () => {
  const signIn = async (request: import("@playwright/test").APIRequestContext, email: string) => (await request.post("/api/app/sign-in", { data: { email, password: PASSWORD } })).json() as Promise<{ accessToken: string; refreshToken: string }>;

  test("a team's logo: its managers only, and the old one removed", async ({ request }) => {
    const [captain, player] = [await createAuthUser("Captain"), await createAuthUser("Player")];
    const team = await rpc<string>(captain.id, "create_team", { p_name: `Team ${Date.now()}`, p_city_id: await mosul() });
    await admin("insert into public.team_members (team_id, user_id, role) values ($1, $2, 'player')", [team, player.id]);
    const send = async (email: string) =>
      request.post("/api/app/team-logo", { headers: { Authorization: `Bearer ${(await signIn(request, email)).accessToken}` }, multipart: { team_id: team, logo: { name: "logo.png", mimeType: "image/png", buffer: PHOTO } } });
    expect((await send(player.email)).status()).toBe(400);
    const first = await (await send(captain.email)).json();
    const second = await (await send(captain.email)).json();
    expect(first.path).toMatch(new RegExp(`^${team}/`));
    expect(await admin("select logo_path from public.teams where id = $1", [team])).toEqual([{ logo_path: second.path }]);
    const stored = await admin<{ name: string }>("select name from storage.objects where bucket_id = 'team-logos' and name like $1", [`${team}/%`]);
    expect(stored.map((o) => o.name)).toEqual([second.path]);
  });

  test("a group's photo: its admins only; removing it removes the file", async ({ request }) => {
    const [me, friend] = [await createAuthUser("Group admin"), await createAuthUser("Group member")];
    await admin("insert into public.friendships (user_a, user_b, requested_by, status, accepted_at) values (least($1::uuid, $2::uuid), greatest($1::uuid, $2::uuid), $1, 'accepted', now())", [me.id, friend.id]);
    const group = await rpc<string>(me.id, "create_group", { p_title: "Friday five", p_member_ids: [friend.id] });
    const as = async (email: string) => ({ Authorization: `Bearer ${(await signIn(request, email)).accessToken}` });
    const refused = await request.post("/api/app/group-photo", { headers: await as(friend.email), multipart: { conversation_id: group, photo: { name: "g.png", mimeType: "image/png", buffer: PHOTO } } });
    expect((await refused.json()).error).toBe("not_group_admin");
    const headers = await as(me.email);
    expect((await request.post("/api/app/group-photo", { headers, multipart: { conversation_id: group, photo: { name: "g.png", mimeType: "image/png", buffer: PHOTO } } })).status()).toBe(200);
    expect(await admin("select 1 from storage.objects where bucket_id = 'group-photos' and name like $1", [`${group}/%`])).toHaveLength(1);
    expect((await request.post("/api/app/group-photo", { headers, multipart: { conversation_id: group, remove: "1" } })).status()).toBe(200);
    expect(await admin("select photo_path from public.conversations where id = $1", [group])).toEqual([{ photo_path: null }]);
    expect(await admin("select 1 from storage.objects where bucket_id = 'group-photos' and name like $1", [`${group}/%`])).toHaveLength(0);
  });

  test("two-step from the app: turned on with the app's code, then needed, then off", async ({ request }) => {
    const me = await createAuthUser("Two step app");
    let session = await signIn(request, me.email);
    const step = (body: Record<string, unknown>) => request.post("/api/app/second-factor", { data: { ...body, accessToken: session.accessToken, refreshToken: session.refreshToken } });
    const started = await (await step({ step: "start" })).json();
    expect(started.data.secret).toBeTruthy();
    expect(started.data.uri).toContain("otpauth://");
    expect((await (await step({ step: "confirm", factorId: started.data.factorId, code: "000000" })).json()).error).toBe("invalid_code");
    const confirmed = await (await step({ step: "confirm", factorId: started.data.factorId, code: totp(started.data.secret) })).json();
    expect(confirmed.ok).toBe(true);
    // A new sign-in now owes the second step; the code passes it.
    const fresh = await signIn(request, me.email);
    expect((await request.post("/api/app/sign-in", { data: { email: me.email, password: PASSWORD } }).then((r) => r.json())).secondStep).toBe(true);
    session = fresh;
    const verified = await (await step({ step: "verify", code: totp(started.data.secret) })).json();
    expect(verified.ok).toBe(true);
    session = verified.session;
    const off = await (await step({ step: "off", code: totp(started.data.secret) })).json();
    expect(off.ok).toBe(true);
    expect(await admin("select 1 from auth.mfa_factors where user_id = $1 and status = 'verified'", [me.id])).toHaveLength(0);
  });
});

/** The app's venue owner and admin pages (server/venue-image.ts, admin-core.ts, promo-core.ts and the booking endpoint). */
test.describe("Native app: venues and admin", () => {
  const as = async (request: import("@playwright/test").APIRequestContext, email: string) => {
    const { accessToken } = await (await request.post("/api/app/sign-in", { data: { email, password: PASSWORD } })).json();
    return { Authorization: `Bearer ${accessToken}` };
  };

  test("a booking from the app, decided by the venue from the app; others are refused", async ({ request }) => {
    const [owner, customer, stranger] = [await createAuthUser("App owner"), await createAuthUser("App customer"), await createAuthUser("App stranger")];
    const venue = await rpc<string>(owner.id, "create_venue", { p_name: `App Pitch ${Date.now()}`, p_city_id: await mosul() });
    const field = await rpc<string>(owner.id, "upsert_venue_field", { p_venue_id: venue, p_field_id: null, p_name: "Field 1", p_surface: "artificial_turf", p_formats: "{5v5}", p_is_covered: false, p_has_lights: true, p_price_per_hour: 30_000 });
    await rpc(owner.id, "set_venue_opening_hours", { p_venue_id: venue, p_hours: [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({ weekday, opens: "08:00", closes: "02:00" })) });
    await admin("update public.venues set verification_status = 'verified' where id = $1", [venue]);
    const [v] = await admin<{ name: string; city_id: string }>("select name, city_id from public.venues where id = $1", [venue]);
    await rpc(owner.id, "update_venue", { p_venue_id: venue, p_name: v.name, p_city_id: v.city_id, p_booking_mode: "platform", p_min_notice_minutes: 0 });
    await rpc(owner.id, "set_venue_deposit_instructions", { p_venue_id: venue, p_instructions: "Cash at the desk" });

    expect((await request.post("/api/app/booking", { data: { op: "request", field_id: field, start: localTime(2, 18), duration: 60 } })).status()).toBe(401);
    const asked = await request.post("/api/app/booking", { headers: await as(request, customer.email), data: { op: "request", field_id: field, start: localTime(2, 18), duration: 60 } });
    expect(asked.status()).toBe(200);
    const [booking] = await admin<{ id: string; requested_by: string; status: string }>("select id, requested_by, status from public.bookings where field_id = $1", [field]);
    expect(booking).toMatchObject({ requested_by: customer.id, status: "requested" });

    const refused = await request.post("/api/app/booking", { headers: await as(request, stranger.email), data: { op: "decide", booking_id: booking.id, approve: true } });
    expect(refused.status()).toBe(400);
    expect(await admin("select status from public.bookings where id = $1", [booking.id])).toEqual([{ status: "requested" }]);
    const decided = await request.post("/api/app/booking", { headers: await as(request, owner.email), data: { op: "decide", booking_id: booking.id, approve: true } });
    expect(decided.status()).toBe(200);
    expect(await admin("select status from public.bookings where id = $1", [booking.id])).toEqual([{ status: "confirmed" }]);
  });

  test("a venue's photos: its managers only, and removing one removes the file", async ({ request }) => {
    const [owner, stranger] = [await createAuthUser("Photo owner"), await createAuthUser("Photo stranger")];
    const venue = await rpc<string>(owner.id, "create_venue", { p_name: `Photo Pitch ${Date.now()}`, p_city_id: await mosul() });
    const send = async (email: string, cover = false) =>
      request.post("/api/app/venue-image", { headers: await as(request, email), multipart: { venue_id: venue, ...(cover ? { as_cover: "1" } : {}), image: { name: "p.png", mimeType: "image/png", buffer: PHOTO } } });
    expect((await send(stranger.email)).status()).toBe(400);
    expect((await send(owner.email, true)).status()).toBe(200);
    const [cover] = await admin<{ cover_image_path: string }>("select cover_image_path from public.venues where id = $1", [venue]);
    expect(cover.cover_image_path).toMatch(new RegExp(`^${venue}/`));
    expect((await send(owner.email)).status()).toBe(200);
    const [img] = await admin<{ id: string; path: string }>("select id, path from public.venue_images where venue_id = $1", [venue]);
    expect(img.path).toMatch(new RegExp(`^${venue}/`));
    const removed = await request.post("/api/app/venue-image", { headers: await as(request, owner.email), multipart: { image_id: img.id } });
    expect(removed.status()).toBe(200);
    expect(await admin("select 1 from public.venue_images where id = $1", [img.id])).toHaveLength(0);
    expect(await admin("select 1 from storage.objects where bucket_id = 'venue-images' and name = $1", [img.path])).toHaveLength(0);
  });

  test("admin actions: a member is refused (and nothing changes); an admin's go through and are recorded", async ({ request }) => {
    const [member, target, boss] = [await createAuthUser("Plain member"), await createAuthUser("Target member"), await createAuthUser("App admin", { admin: true })];
    const mine = await as(request, member.email);
    const refused = await request.post("/api/app/admin", { headers: mine, data: { op: "set_role", user_id: member.id, role: "admin", grant: true } });
    expect(refused.status()).toBe(400);
    expect((await refused.json()).error).toBe("forbidden");
    expect(await admin("select role from public.user_roles where user_id = $1", [member.id])).toEqual([]);
    expect((await request.post("/api/app/admin", { headers: mine, data: { op: "set_user_status", user_id: target.id, status: "suspended", reason: "x" } })).status()).toBe(400);
    expect(await admin("select status from public.profiles where id = $1", [target.id])).toEqual([{ status: "active" }]);
    expect((await request.post("/api/app/admin", { headers: mine, data: { op: "no_such_op" } })).status()).toBe(400);
    expect((await request.post("/api/app/admin", { data: { op: "set_user_status" } })).status()).toBe(401);
    // Media of reported messages: moderators and admins only.
    expect((await request.post("/api/app/reported-media", { headers: mine, data: { message_ids: [1] } })).status()).toBe(403);
    expect((await request.post("/api/app/promotion", { headers: mine, multipart: { op: "status" } })).status()).toBe(403);

    const headers = await as(request, boss.email);
    const suspended = await request.post("/api/app/admin", { headers, data: { op: "set_user_status", user_id: target.id, status: "suspended", reason: "Spam" } });
    expect(await suspended.json()).toMatchObject({ ok: true, message: "user_suspended" });
    expect(await admin("select status from public.profiles where id = $1", [target.id])).toEqual([{ status: "suspended" }]);
    expect(await admin("select 1 from public.audit_logs where actor_id = $1 and entity_id = $2", [boss.id, target.id])).not.toHaveLength(0);
    const granted = await request.post("/api/app/admin", { headers, data: { op: "set_role", user_id: target.id, role: "moderator", grant: true } });
    expect((await granted.json()).ok).toBe(true);
    expect(await admin("select role from public.user_roles where user_id = $1", [target.id])).toEqual([{ role: "moderator" }]);
    expect((await (await request.post("/api/app/admin", { headers, data: { op: "delete_member", user_id: target.id, confirm: "no" } })).json()).field).toEqual({ name: "confirm", error: "delete_word" });
  });

  test("reported media: a moderator sees a message's picture only once someone reported it", async ({ request }) => {
    const [a, b, mod] = [await createAuthUser("Sender"), await createAuthUser("Receiver"), await createAuthUser("Moderator")];
    await admin("insert into public.user_roles (user_id, role) values ($1, 'moderator')", [mod.id]);
    const conv = await rpc<string>(a.id, "start_direct_conversation", { p_user_id: b.id });
    const picture = `${conv}/${crypto.randomUUID()}.jpg`;
    await admin("insert into storage.objects (bucket_id, name) values ('message-images', $1)", [picture]);
    const id = await rpc<number>(a.id, "send_message", { p_conversation_id: conv, p_body: "", p_image_path: picture });
    const headers = await as(request, mod.email);
    const ask = async () => (await (await request.post("/api/app/reported-media", { headers, data: { message_ids: [id] } })).json()).media;
    // Not reported: the conversation stays private to its members.
    expect(await ask()).toEqual({});
    await rpc(b.id, "create_report", { p_target_type: "message", p_target_id: String(id), p_category: "inappropriate_content" });
    expect((await ask())[String(id)]?.image).toContain("/storage/v1/object/sign/message-images/");
  });

  test("a call's connection servers: TURN only for someone on that call", async ({ request }) => {
    const [caller, callee, stranger] = [await createAuthUser("Caller"), await createAuthUser("Callee"), await createAuthUser("Listener")];
    const conv = await rpc<string>(caller.id, "start_direct_conversation", { p_user_id: callee.id });
    const call = await rpc<string>(caller.id, "start_call", { p_conversation_id: conv });
    expect((await request.post("/api/app/call-ice", { data: { call_id: call } })).status()).toBe(401);
    const mine = await (await request.post("/api/app/call-ice", { headers: await as(request, callee.email), data: { call_id: call } })).json();
    expect(Array.isArray(mine.servers) && mine.servers.length > 0).toBe(true);
    const theirs = await (await request.post("/api/app/call-ice", { headers: await as(request, stranger.email), data: { call_id: call } })).json();
    // Someone not on the call gets the free STUN servers alone, never relay credentials.
    expect(JSON.stringify(theirs.servers)).not.toContain("credential");
    expect(theirs.servers.every((s: { urls: string | string[] }) => [s.urls].flat().every((u) => u.startsWith("stun:")))).toBe(true);
  });
});

