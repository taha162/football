-- Three things the app shows, managed by the admins (site and app):
--   1. picture banners on the home screen (2:1, up to 10, each may link to a
--      page of the app or a web address);
--   2. a notice that a new version of the app is out (shown once a day until
--      the member updates);
--   3. a link that invites to a match: whoever opens it is invited, as if the
--      organizer had invited them by name (a private match included).

-- ---------------------------------------------------------------------------
-- 1. Home banners
-- ---------------------------------------------------------------------------

create table if not exists public.home_banners (
  id uuid primary key default gen_random_uuid(),
  image_path text not null check (image_path ~ '^[A-Za-z0-9/_.-]{1,200}$'),
  -- A page of the app (/venues/…, /matches/…) or a web address.
  link text check (link is null or (char_length(link) <= 500 and (link ~ '^https://[^[:space:]]+$' or link ~ '^/[A-Za-z0-9/_?=&.-]*$'))),
  position int not null default 0,
  is_active boolean not null default true,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists home_banners_order on public.home_banners (position, created_at) where is_active;
create index if not exists home_banners_created_by on public.home_banners (created_by);

alter table public.home_banners enable row level security;
drop policy if exists home_banners_read on public.home_banners;
create policy home_banners_read on public.home_banners for select using (is_active or private.is_admin());
-- Two-step verification, as on every table (0027).
drop policy if exists second_factor on public.home_banners;
create policy second_factor on public.home_banners as restrictive for all to authenticated
  using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()));
grant select on public.home_banners to anon, authenticated;

-- The pictures: public to read, written by admins only.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('home-banners', 'home-banners', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists home_banners_write on storage.objects';
    execute $p$
      create policy home_banners_write on storage.objects for insert to authenticated
        with check (bucket_id = 'home-banners' and private.is_admin())
    $p$;
    execute 'drop policy if exists home_banners_delete on storage.objects';
    execute $p$
      create policy home_banners_delete on storage.objects for delete to authenticated
        using (bucket_id = 'home-banners' and private.is_admin())
    $p$;
  end if;
end $$;

create or replace function public.admin_add_home_banner(p_image_path text, p_link text default null)
returns uuid language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_admin();
  v_id uuid;
begin
  if (select count(*) from public.home_banners) >= 10 then
    raise exception 'banner_limit' using errcode = 'P0001';
  end if;
  insert into public.home_banners (image_path, link, position, created_by)
  values (btrim(p_image_path), nullif(btrim(coalesce(p_link, '')), ''),
          coalesce((select max(position) + 1 from public.home_banners), 0), v_uid)
  returning id into v_id;
  perform private.audit('banner.added', 'banner', v_id::text, jsonb_build_object('link', p_link));
  return v_id;
end $$;

create or replace function public.admin_update_home_banner(p_id uuid, p_link text, p_is_active boolean)
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.home_banners set link = nullif(btrim(coalesce(p_link, '')), ''), is_active = p_is_active where id = p_id;
  if not found then
    raise exception 'banner_not_found' using errcode = 'P0002';
  end if;
  perform private.audit('banner.updated', 'banner', p_id::text, jsonb_build_object('link', p_link, 'active', p_is_active));
end $$;

-- Gone from the list; its picture is removed by the admin's client (storage policy above).
create or replace function public.admin_delete_home_banner(p_id uuid)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_path text;
begin
  perform private.require_admin();
  delete from public.home_banners where id = p_id returning image_path into v_path;
  if v_path is null then
    raise exception 'banner_not_found' using errcode = 'P0002';
  end if;
  perform private.audit('banner.deleted', 'banner', p_id::text, '{}'::jsonb);
  return v_path;
end $$;

-- The order shown: the ids in their new order.
create or replace function public.admin_order_home_banners(p_ids uuid[])
returns void language plpgsql security definer set search_path = '' as $$
begin
  perform private.require_admin();
  update public.home_banners b set position = o.n - 1
  from unnest(p_ids) with ordinality as o(id, n)
  where b.id = o.id;
end $$;

revoke all on function public.admin_add_home_banner(text, text) from public, anon;
revoke all on function public.admin_update_home_banner(uuid, text, boolean) from public, anon;
revoke all on function public.admin_delete_home_banner(uuid) from public, anon;
revoke all on function public.admin_order_home_banners(uuid[]) from public, anon;
grant execute on function public.admin_add_home_banner(text, text) to authenticated;
grant execute on function public.admin_update_home_banner(uuid, text, boolean) to authenticated;
grant execute on function public.admin_delete_home_banner(uuid) to authenticated;
grant execute on function public.admin_order_home_banners(uuid[]) to authenticated;

-- ---------------------------------------------------------------------------
-- 2. The new-version notice (a public setting the app reads at launch)
-- ---------------------------------------------------------------------------

insert into public.platform_settings (key, value, description, is_public) values
  ('app.update',
   '{"active": false, "build": 0, "title": "", "body": "", "android_url": "", "ios_url": ""}'::jsonb,
   'نافذة التحديث في التطبيق: تظهر لمن رقم بنائه أقل من build، مرة في اليوم', true)
on conflict (key) do nothing;

create or replace function public.admin_set_app_update(
  p_active boolean, p_build int, p_title text, p_body text, p_android_url text, p_ios_url text
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_admin();
  v_value jsonb;
begin
  if p_build is null or p_build < 0 then
    raise exception 'invalid_setting_value' using errcode = '22023';
  end if;
  if char_length(coalesce(p_title, '')) > 80 or char_length(coalesce(p_body, '')) > 600 then
    raise exception 'invalid_setting_value' using errcode = '22023';
  end if;
  if coalesce(p_android_url, '') !~ '^(https://[^[:space:]]+)?$' or coalesce(p_ios_url, '') !~ '^(https://[^[:space:]]+)?$'
     or char_length(coalesce(p_android_url, '')) > 500 or char_length(coalesce(p_ios_url, '')) > 500 then
    raise exception 'invalid_url' using errcode = '22023';
  end if;
  if p_active and btrim(coalesce(p_title, '')) = '' then
    raise exception 'invalid_setting_value' using errcode = '22023';
  end if;
  v_value := jsonb_build_object('active', coalesce(p_active, false), 'build', p_build,
    'title', btrim(coalesce(p_title, '')), 'body', btrim(coalesce(p_body, '')),
    'android_url', coalesce(p_android_url, ''), 'ios_url', coalesce(p_ios_url, ''));
  insert into public.platform_settings (key, value, description, is_public, updated_by, updated_at)
  values ('app.update', v_value, 'نافذة التحديث في التطبيق', true, v_uid, now())
  on conflict (key) do update set value = excluded.value, updated_by = v_uid, updated_at = now();
  perform private.audit('setting.updated', 'setting', 'app.update', jsonb_build_object('to', v_value));
end $$;
revoke all on function public.admin_set_app_update(boolean, int, text, text, text, text) from public, anon;
grant execute on function public.admin_set_app_update(boolean, int, text, text, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- 3. A match's invite link
-- ---------------------------------------------------------------------------

-- Kept apart from the match: only its organizer reads the code (through
-- match_invite_code), never whoever can see the match.
create table if not exists public.match_invite_links (
  match_id uuid primary key references public.matches(id) on delete cascade,
  code text not null unique check (code ~ '^[0-9a-f]{32}$'),
  created_at timestamptz not null default now()
);
alter table public.match_invite_links enable row level security;
-- No policy to read or write: through the functions below only.
drop policy if exists second_factor on public.match_invite_links;
create policy second_factor on public.match_invite_links as restrictive for all to authenticated
  using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()));

-- The organizer's link code (made the first time; a new one with p_reset,
-- which ends the old link).
create or replace function public.match_invite_code(p_match_id uuid, p_reset boolean default false)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_code text;
begin
  if not private.is_match_organizer(p_match_id, v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  select code into v_code from public.match_invite_links where match_id = p_match_id;
  if v_code is null or p_reset then
    v_code := replace(gen_random_uuid()::text, '-', '');
    insert into public.match_invite_links (match_id, code) values (p_match_id, v_code)
    on conflict (match_id) do update set code = excluded.code, created_at = now();
  end if;
  return v_code;
end $$;

-- Opening the link: the member is invited to the match (as by name), and
-- can then see it and join. Nothing for the organizer or someone already in.
create or replace function public.accept_match_invite_link(p_match_id uuid, p_code text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  m public.matches%rowtype;
begin
  perform private.rate_limit(v_uid, 'invite_link', 30, interval '1 hour');
  select * into m from public.matches where id = p_match_id;
  if not found or not exists (select 1 from public.match_invite_links l where l.match_id = p_match_id and l.code = lower(btrim(coalesce(p_code, '')))) then
    raise exception 'invite_link_invalid' using errcode = 'P0001';
  end if;
  if m.status in ('cancelled', 'completed') or m.starts_at <= now() then
    raise exception 'match_not_editable' using errcode = 'P0001';
  end if;
  if m.organizer_id = v_uid or exists (
    select 1 from public.match_participants p where p.match_id = p_match_id and p.user_id = v_uid and p.status in ('confirmed', 'pending')
  ) then
    return 'member';
  end if;
  insert into public.match_invitations (match_id, invitee_id, invited_by, status)
  values (p_match_id, v_uid, m.organizer_id, 'pending')
  on conflict do nothing;
  return 'invited';
end $$;

revoke all on function public.match_invite_code(uuid, boolean) from public, anon;
revoke all on function public.accept_match_invite_link(uuid, text) from public, anon;
grant execute on function public.match_invite_code(uuid, boolean) to authenticated;
grant execute on function public.accept_match_invite_link(uuid, text) to authenticated;
