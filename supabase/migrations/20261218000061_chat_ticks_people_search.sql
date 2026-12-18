-- Message ticks, finding players, and a notification test (…0061).
--
-- 1. Delivered. A one-to-one conversation already shows «seen» from each
--    member's last read (conversation_reads, 0033). Now also when the other
--    member's app received the messages: conversation_deliveries, one row per
--    member, moved forward by their app (mark_conversations_delivered) when
--    messages reach it. The sender's ticks: one (sent), two (delivered), two
--    green (read). Readable as conversation_reads are: your own row, and the
--    other member's in a direct conversation. Live through realtime.
-- 2. Finding players by name or username («ابحث عن لاعب»): trigram indexes,
--    so a search inside names stays fast as members grow.
-- 3. A test notification for oneself (Settings → «أرسل إشعاراً تجريبياً»):
--    the whole path, phone permission to push, in one tap. Once per 30 s.
--
-- Changes no existing data. Safe to run twice.

create table if not exists public.conversation_deliveries (
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  last_delivered_at timestamptz not null default now(),
  primary key (conversation_id, user_id)
);
create index if not exists conversation_deliveries_user_idx on public.conversation_deliveries(user_id);
alter table public.conversation_deliveries enable row level security;
revoke all on table public.conversation_deliveries from anon, authenticated;
grant select on table public.conversation_deliveries to authenticated;

drop policy if exists conversation_deliveries_read on public.conversation_deliveries;
create policy conversation_deliveries_read on public.conversation_deliveries for select
  using (user_id = (select auth.uid())
         or ((select auth.uid()) is not null and private.is_direct_member(conversation_id, (select auth.uid()))));
-- Two-step verification, as on every other table (0027).
drop policy if exists second_factor on public.conversation_deliveries;
create policy second_factor on public.conversation_deliveries as restrictive for all to authenticated
  using ((select private.mfa_satisfied())) with check ((select private.mfa_satisfied()));

do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (select 1 from pg_publication_tables
                     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'conversation_deliveries') then
    alter publication supabase_realtime add table public.conversation_deliveries;
  end if;
end $$;

-- The caller's app received what is in their direct conversations: each one
-- with a message newer than their last delivery moves forward to now.
create or replace function public.mark_conversations_delivered()
returns integer language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_count integer;
begin
  insert into public.conversation_deliveries (conversation_id, user_id, last_delivered_at)
  select c.id, v_uid, now()
    from public.conversation_members m
    join public.conversations c on c.id = m.conversation_id and c.kind = 'direct'
    left join public.conversation_deliveries d on d.conversation_id = c.id and d.user_id = v_uid
   where m.user_id = v_uid
     and c.last_message_at is not null
     and (d.last_delivered_at is null or d.last_delivered_at < c.last_message_at)
  on conflict (conversation_id, user_id) do update set last_delivered_at = excluded.last_delivered_at;
  get diagnostics v_count = row_count;
  return v_count;
end $$;
revoke all on function public.mark_conversations_delivered() from public, anon;
grant execute on function public.mark_conversations_delivered() to authenticated;

-- Finding players: a name fragment or the start of a username.
create extension if not exists pg_trgm with schema extensions;
create index if not exists profiles_display_name_trgm_idx on public.profiles using gin (display_name extensions.gin_trgm_ops);
create index if not exists profiles_username_trgm_idx on public.profiles using gin (username extensions.gin_trgm_ops);

-- A notification to oneself, sent as a push like any other.
create or replace function public.send_test_notification()
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
begin
  if exists (select 1 from public.notifications
              where user_id = v_uid and type = 'push_test' and created_at > now() - interval '30 seconds') then
    raise exception 'rate_limited' using errcode = 'P0001';
  end if;
  insert into public.notifications (user_id, type, payload) values (v_uid, 'push_test', '{}'::jsonb);
end $$;
revoke all on function public.send_test_notification() from public, anon;
grant execute on function public.send_test_notification() to authenticated;
