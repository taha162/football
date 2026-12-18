-- =============================================================================
-- Notifications reach phones at once, and admins notify everyone (0062;
-- after 0051, 0054 and 0061).
--
-- 1. The database wakes the site itself. A notification or a message waiting
--    for a phone (private.push_outbox) is sent when the site is told; the
--    database told it only with two Vault secrets set by hand (0051, section
--    22 of DEPLOYMENT.md), else the scheduled job sent it, which GitHub runs
--    every few hours rather than every 15 minutes, and a notification more
--    than an hour old is dropped. Now the database makes its own token
--    (private.push_wakeup, never shown to members), the site's production
--    server registers its address with it (push_wakeup_register, server key
--    only), and each queued push wakes the site with that token. The Vault
--    secrets still work where they are set.
--
-- 2. Notifications to everyone (admins, site and app): a title, a text, an
--    optional picture (storage bucket 'broadcasts', written by admins) and an
--    optional link (a page of the app or a web address). Every active member
--    gets it in the bell, and on the phone. public.broadcasts keeps what was
--    sent, by whom, to how many.
--
-- Adds tables, functions and a bucket; changes no existing data. Safe to run
-- twice.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- 1. The site's wake-up
-- ---------------------------------------------------------------------------

create table if not exists private.push_wakeup (
  id boolean primary key default true check (id),
  -- The production site's /api/push, registered by the site itself.
  endpoint text check (endpoint is null or (char_length(endpoint) <= 300 and endpoint ~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?/api/push$')),
  -- Made here, read only by the site's server key: two random UUIDs, 64 hex characters.
  token text not null default replace(gen_random_uuid()::text || gen_random_uuid()::text, '-', ''),
  updated_at timestamptz not null default now()
);
insert into private.push_wakeup (id) values (true) on conflict (id) do nothing;
revoke all on private.push_wakeup from public, anon, authenticated;

-- The site (server key), from its production server: where to wake it, and
-- the token it will be woken with.
create or replace function public.push_wakeup_register(p_endpoint text)
returns text language plpgsql security definer set search_path = '' as $$
declare
  v_token text;
begin
  if p_endpoint is null or p_endpoint !~ '^https://[A-Za-z0-9.-]+(:[0-9]+)?/api/push$' or char_length(p_endpoint) > 300 then
    raise exception 'invalid_endpoint' using errcode = '22023';
  end if;
  insert into private.push_wakeup (id) values (true) on conflict (id) do nothing;
  update private.push_wakeup
     set endpoint = p_endpoint, updated_at = now()
   where id and endpoint is distinct from p_endpoint;
  select token into v_token from private.push_wakeup where id;
  return v_token;
end $$;

-- The site (server key): the token a wake-up must carry.
create or replace function public.push_wakeup_token()
returns text language sql stable security definer set search_path = '' as $$
  select token from private.push_wakeup where id;
$$;

-- Wakes the site: the Vault address wins where it is set (0051); the token
-- goes with every wake-up, the Vault secret too where it is set, so either
-- is enough for the site. pg_net sends it after the transaction commits.
create or replace function private.wake_push()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_endpoint text;
  v_token text;
  v_vault_endpoint text;
  v_secret text;
  v_headers jsonb := jsonb_build_object('Content-Type', 'application/json');
begin
  if not exists (select 1 from pg_extension where extname = 'pg_net') then
    return;
  end if;
  select endpoint, token into v_endpoint, v_token from private.push_wakeup where id;
  if exists (select 1 from pg_namespace where nspname = 'vault') then
    execute $q$select (select decrypted_secret from vault.decrypted_secrets where name = 'push_endpoint' limit 1),
                      (select decrypted_secret from vault.decrypted_secrets where name = 'push_secret' limit 1)$q$
       into v_vault_endpoint, v_secret;
  end if;
  v_endpoint := coalesce(nullif(btrim(coalesce(v_vault_endpoint, '')), ''), v_endpoint);
  if v_endpoint is null or (v_token is null and v_secret is null) then
    return;
  end if;
  if v_token is not null then
    v_headers := v_headers || jsonb_build_object('X-Push-Token', v_token);
  end if;
  if v_secret is not null then
    v_headers := v_headers || jsonb_build_object('Authorization', 'Bearer ' || v_secret);
  end if;
  execute 'select net.http_post(url := $1, headers := $2, body := $3, timeout_milliseconds := 5000)'
    using v_endpoint, v_headers, '{}'::jsonb;
end $$;

-- Something queued for a phone: wake the site at once.
create or replace function private.kick_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform private.wake_push();
  return null;
exception when others then
  -- A failed wake-up never stops a message or a notification: the scheduled job sends it later.
  return null;
end $$;

-- The site (server key): more is waiting than one wake-up sends (a
-- notification to everyone): wake it again, from the database, so the next
-- round runs in a fresh request.
create or replace function public.push_wake_again()
returns void language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.push_outbox) then
    perform private.wake_push();
  end if;
end $$;

revoke all on function public.push_wakeup_register(text) from public, anon, authenticated;
revoke all on function public.push_wakeup_token() from public, anon, authenticated;
revoke all on function private.kick_push() from public, anon, authenticated;
revoke all on function private.wake_push() from public, anon, authenticated;
revoke all on function public.push_wake_again() from public, anon, authenticated;
grant execute on function public.push_wakeup_register(text) to service_role;
grant execute on function public.push_wake_again() to service_role;
grant execute on function public.push_wakeup_token() to service_role;

-- ---------------------------------------------------------------------------
-- 2. Notifications to everyone
-- ---------------------------------------------------------------------------

create table if not exists public.broadcasts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(btrim(title)) between 1 and 80),
  body text not null check (char_length(btrim(body)) between 1 and 500),
  image_path text check (image_path is null or (image_path ~ '^[A-Za-z0-9/_.-]{1,200}$' and image_path !~ '(^|/)\.\.?(/|$)')),
  -- A page of the app (/venues/…) or a web address, as home banners (0058).
  -- Not "//…": that leaves the site for another one.
  link text check (link is null or (char_length(link) <= 500 and (link ~ '^https://[^[:space:]]+$' or (link ~ '^/[A-Za-z0-9/_?=&.-]*$' and link !~ '^//')))),
  recipients int not null default 0,
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now()
);
create index if not exists broadcasts_created on public.broadcasts (created_at desc);
create index if not exists broadcasts_created_by on public.broadcasts (created_by);

alter table public.broadcasts enable row level security;
drop policy if exists broadcasts_admin_read on public.broadcasts;
create policy broadcasts_admin_read on public.broadcasts for select to authenticated using (private.is_admin());
drop policy if exists second_factor on public.broadcasts;
create policy second_factor on public.broadcasts as restrictive for all to authenticated
  using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()));
revoke all on public.broadcasts from anon;
grant select on public.broadcasts to authenticated;

-- The pictures: public to read (the bell and the phone show them), written by admins only.
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('broadcasts', 'broadcasts', true, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = excluded.public, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
    execute 'drop policy if exists broadcasts_write on storage.objects';
    execute $p$
      create policy broadcasts_write on storage.objects for insert to authenticated
        with check (bucket_id = 'broadcasts' and private.is_admin())
    $p$;
    execute 'drop policy if exists broadcasts_delete on storage.objects';
    execute $p$
      create policy broadcasts_delete on storage.objects for delete to authenticated
        using (bucket_id = 'broadcasts' and private.is_admin())
    $p$;
  end if;
end $$;

-- An admin notifies every active member: in the bell (type 'broadcast', the
-- text in its payload) and on their phones (the push queue, as any
-- notification). Returns how many it went to. One every 30 seconds at most,
-- so a double tap doesn't send it twice.
create or replace function public.admin_send_broadcast(p_title text, p_body text, p_image_path text default null, p_link text default null)
returns int language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_admin();
  v_title text := btrim(coalesce(p_title, ''));
  v_body text := btrim(coalesce(p_body, ''));
  v_image text := nullif(btrim(coalesce(p_image_path, '')), '');
  v_link text := nullif(btrim(coalesce(p_link, '')), '');
  v_id uuid;
  v_count int;
begin
  if char_length(v_title) not between 1 and 80 or char_length(v_body) not between 1 and 500 then
    raise exception 'invalid_broadcast' using errcode = '22023';
  end if;
  -- A file in the bucket: no way out of it ("..").
  if v_image is not null and (v_image !~ '^[A-Za-z0-9/_.-]{1,200}$' or v_image ~ '(^|/)\.\.?(/|$)') then
    raise exception 'invalid_broadcast' using errcode = '22023';
  end if;
  if v_link is not null and not (char_length(v_link) <= 500 and (v_link ~ '^https://[^[:space:]]+$' or (v_link ~ '^/[A-Za-z0-9/_?=&.-]*$' and v_link !~ '^//'))) then
    raise exception 'invalid_link' using errcode = '22023';
  end if;
  -- One at a time, everywhere: the check and the insert can't race.
  perform pg_advisory_xact_lock(hashtextextended('admin_send_broadcast', 0));
  if exists (select 1 from public.broadcasts where created_at > now() - interval '30 seconds') then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.broadcasts (title, body, image_path, link, created_by)
  values (v_title, v_body, v_image, v_link, v_uid)
  returning id into v_id;
  insert into public.notifications (user_id, type, payload, dedupe_key)
  select p.id, 'broadcast',
         jsonb_strip_nulls(jsonb_build_object('broadcast_id', v_id, 'title', v_title, 'body', v_body, 'image', v_image, 'link', v_link)),
         'broadcast:' || v_id
    from public.profiles p
   where p.status = 'active'
  on conflict do nothing;
  get diagnostics v_count = row_count;
  update public.broadcasts set recipients = v_count where id = v_id;
  perform private.audit('broadcast.sent', 'broadcast', v_id::text, jsonb_build_object('recipients', v_count, 'title', v_title));
  return v_count;
end $$;

revoke all on function public.admin_send_broadcast(text, text, text, text) from public, anon;
grant execute on function public.admin_send_broadcast(text, text, text, text) to authenticated;
