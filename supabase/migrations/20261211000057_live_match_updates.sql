-- Live match updates without per-member load: the database says "this match
-- changed" on a broadcast topic, and only the screens open on it read it again.
--
-- A change to a match (or to who plays in it) sends a broadcast with only the
-- match's id:
--   match:<id>       the match's page
--   matches:<city>   the lists of the match's city
-- The app then reads the match through its usual queries and their rules, so a
-- signal carries nothing a member couldn't already read. Unlike watching the
-- tables (postgres changes), no row is checked against every member watching
-- it: one small message per change, whatever the number of members.
--
-- Topics are private: a member may listen to a match they may see and to any
-- city's list; nobody may send on them (only the database does).

create or replace function private.live_topic_allowed(p_topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if (select auth.uid()) is null then
    return false;
  end if;
  if p_topic like 'matches:%' then
    return private.try_uuid(substr(p_topic, 9)) is not null;
  end if;
  if p_topic like 'match:%' then
    v_id := private.try_uuid(substr(p_topic, 7));
    return v_id is not null and private.can_view_match(v_id);
  end if;
  return false;
end $$;
revoke all on function private.live_topic_allowed(text) from public;
grant execute on function private.live_topic_allowed(text) to authenticated;

create or replace function private.live_match_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  -- A live signal never stops a write: without realtime it is just skipped.
  begin
    if tg_table_name = 'matches' then
      perform realtime.send(jsonb_build_object('id', r.id), 'changed', 'match:' || r.id, true);
      perform realtime.send(jsonb_build_object('id', r.id), 'changed', 'matches:' || r.city_id, true);
    else
      perform realtime.send(jsonb_build_object('id', r.match_id), 'changed', 'match:' || r.match_id, true);
    end if;
  exception when others then
    null;
  end;
  return null;
end $$;

drop trigger if exists matches_live on public.matches;
create trigger matches_live after insert or update or delete on public.matches
  for each row execute function private.live_match_changed();

drop trigger if exists match_participants_live on public.match_participants;
create trigger match_participants_live after insert or update or delete on public.match_participants
  for each row execute function private.live_match_changed();

do $$
begin
  if to_regclass('realtime.messages') is null
     or not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'realtime' and p.proname = 'topic') then
    raise notice 'realtime authorization is not available here: live match updates stay off';
    return;
  end if;
  execute 'drop policy if exists live_matches_receive on realtime.messages';
  execute $p$
    create policy live_matches_receive on realtime.messages for select to authenticated
      using (realtime.messages.extension = 'broadcast'
             and (select private.live_topic_allowed((select realtime.topic()))))
  $p$;
end $$;
