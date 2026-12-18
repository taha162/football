-- Every page live, and an admin's decision applied at once (…0059).
--
-- 0057 made the database say "this match changed" on broadcast topics. This
-- extends the same signals to the rest of the app, so a page updates the
-- moment what it shows changes, without anyone polling:
--   user:<id>         what concerns one member: their bookings, invitations,
--                     friends, teams, roles and their account itself
--   venue:<id>        a venue's page and dashboard (courts, pictures, hours,
--                     bookings, staff)
--   venues:<city>     a city's venue lists
--   team:<id>         a team's page (members, invitations, requests, challenges)
--   tournament:<id>   a tournament's page (teams, fixtures, announcements)
--   tournaments       the tournament lists
--   app               every open app: the home banners and the public settings
--                     (the update notice among them)
-- A signal carries no data beyond what it is about ({kind, id}); the screen
-- reads again through its usual queries and their rules.
--
-- The account: suspending, restoring or deleting a member sends an 'account'
-- event on their own topic, and their open app or site signs them out on the
-- spot. Suspending also ends their sessions (their sign-in can't be refreshed),
-- on top of the existing sign-in ban the site sets through Auth.
--
-- Topics stay private: a member may listen to their own user topic, to a
-- venue, team or tournament they may see, and to the lists; nobody may send
-- (only the database does). A signal never stops a write: without Realtime it
-- is skipped.

create or replace function private.live_topic_allowed(p_topic text)
returns boolean language plpgsql stable security definer set search_path = '' as $$
declare
  v_id uuid;
begin
  if (select auth.uid()) is null then
    return false;
  end if;
  if p_topic in ('app', 'tournaments') then
    return true;
  end if;
  if p_topic like 'user:%' then
    return private.try_uuid(substr(p_topic, 6)) = (select auth.uid());
  end if;
  if p_topic like 'matches:%' then
    return private.try_uuid(substr(p_topic, 9)) is not null;
  end if;
  if p_topic like 'match:%' then
    v_id := private.try_uuid(substr(p_topic, 7));
    return v_id is not null and private.can_view_match(v_id);
  end if;
  if p_topic like 'venues:%' then
    return private.try_uuid(substr(p_topic, 8)) is not null;
  end if;
  if p_topic like 'venue:%' then
    v_id := private.try_uuid(substr(p_topic, 7));
    return v_id is not null and private.can_view_venue(v_id);
  end if;
  if p_topic like 'team:%' then
    v_id := private.try_uuid(substr(p_topic, 6));
    return v_id is not null and private.can_view_team(v_id);
  end if;
  if p_topic like 'tournament:%' then
    v_id := private.try_uuid(substr(p_topic, 12));
    return v_id is not null and private.can_view_tournament(v_id);
  end if;
  return false;
end $$;
revoke all on function private.live_topic_allowed(text) from public;
grant execute on function private.live_topic_allowed(text) to authenticated;

-- One signal; never in the way of the write that caused it.
create or replace function private.live_send(p_topic text, p_payload jsonb, p_event text default 'changed')
returns void language plpgsql security definer set search_path = '' as $$
begin
  if p_topic is null then
    return;
  end if;
  begin
    perform realtime.send(p_payload, p_event, p_topic, true);
  exception when others then
    null;
  end;
end $$;
revoke all on function private.live_send(text, jsonb, text) from public, anon, authenticated;

-- What changed, by table: which topics hear of it.
create or replace function private.live_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  r record;
  o record;
  v_city uuid;
begin
  if tg_op = 'DELETE' then r := old; else r := new; end if;
  if tg_op = 'UPDATE' then o := old; else o := r; end if;
  begin
  case tg_table_name
    when 'bookings' then
      perform private.live_send('user:' || r.requested_by, jsonb_build_object('kind', 'bookings', 'id', r.id));
      perform private.live_send('venue:' || r.venue_id, jsonb_build_object('kind', 'bookings', 'id', r.id));
      if r.match_id is not null then
        perform private.live_send('match:' || r.match_id, jsonb_build_object('id', r.match_id));
      end if;
    when 'match_invitations' then
      perform private.live_send('user:' || r.invitee_id, jsonb_build_object('kind', 'invitations', 'id', r.match_id));
      perform private.live_send('match:' || r.match_id, jsonb_build_object('id', r.match_id));
    when 'team_invitations' then
      perform private.live_send('user:' || r.invitee_id, jsonb_build_object('kind', 'invitations', 'id', r.team_id));
      perform private.live_send('team:' || r.team_id, jsonb_build_object('kind', 'team', 'id', r.team_id));
    when 'team_join_requests', 'team_members' then
      perform private.live_send('user:' || r.user_id, jsonb_build_object('kind', 'teams', 'id', r.team_id));
      perform private.live_send('team:' || r.team_id, jsonb_build_object('kind', 'team', 'id', r.team_id));
    when 'teams' then
      perform private.live_send('team:' || r.id, jsonb_build_object('kind', 'team', 'id', r.id));
    when 'opponent_challenges' then
      perform private.live_send('team:' || r.challenger_team_id, jsonb_build_object('kind', 'team', 'id', r.challenger_team_id));
      perform private.live_send('team:' || r.target_team_id, jsonb_build_object('kind', 'team', 'id', r.target_team_id));
    when 'friendships' then
      perform private.live_send('user:' || r.user_a, jsonb_build_object('kind', 'friends'));
      perform private.live_send('user:' || r.user_b, jsonb_build_object('kind', 'friends'));
    when 'venues' then
      perform private.live_send('venue:' || r.id, jsonb_build_object('kind', 'venue', 'id', r.id));
      perform private.live_send('venues:' || r.city_id, jsonb_build_object('kind', 'venues'));
      if tg_op = 'UPDATE' and o.city_id is distinct from r.city_id then
        perform private.live_send('venues:' || o.city_id, jsonb_build_object('kind', 'venues'));
      end if;
    when 'venue_fields', 'venue_images', 'venue_opening_hours' then
      perform private.live_send('venue:' || r.venue_id, jsonb_build_object('kind', 'venue', 'id', r.venue_id));
      select city_id into v_city from public.venues where id = r.venue_id;
      perform private.live_send('venues:' || v_city, jsonb_build_object('kind', 'venues'));
    when 'venue_staff' then
      perform private.live_send('venue:' || r.venue_id, jsonb_build_object('kind', 'venue', 'id', r.venue_id));
      perform private.live_send('user:' || r.user_id, jsonb_build_object('kind', 'roles'));
    when 'tournaments' then
      perform private.live_send('tournament:' || r.id, jsonb_build_object('kind', 'tournament', 'id', r.id));
      perform private.live_send('tournaments', jsonb_build_object('kind', 'tournaments'));
    when 'tournament_teams', 'tournament_matches', 'tournament_announcements' then
      perform private.live_send('tournament:' || r.tournament_id, jsonb_build_object('kind', 'tournament', 'id', r.tournament_id));
      if tg_table_name = 'tournament_teams' then
        perform private.live_send('tournaments', jsonb_build_object('kind', 'tournaments'));
      end if;
    when 'home_banners' then
      perform private.live_send('app', jsonb_build_object('kind', 'banners'));
    when 'platform_settings' then
      if r.is_public or o.is_public then
        perform private.live_send('app', jsonb_build_object('kind', 'settings', 'key', r.key));
      end if;
    when 'user_roles' then
      perform private.live_send('user:' || r.user_id, jsonb_build_object('kind', 'roles'));
    else
      null;
  end case;
  exception when others then
    -- A table that changed shape loses its signal, never its write.
    null;
  end;
  return null;
end $$;

do $$
declare
  t text;
begin
  foreach t in array array['bookings', 'match_invitations', 'team_invitations', 'team_join_requests', 'team_members',
                           'teams', 'opponent_challenges', 'friendships', 'venues', 'venue_fields', 'venue_images',
                           'venue_opening_hours', 'venue_staff', 'tournaments', 'tournament_teams', 'tournament_matches',
                           'tournament_announcements', 'home_banners', 'platform_settings', 'user_roles'] loop
    if to_regclass('public.' || t) is null then
      raise notice 'live: no table %, skipped', t;
      continue;
    end if;
    execute format('drop trigger if exists %I on public.%I', t || '_live', t);
    execute format('create trigger %I after insert or update or delete on public.%I for each row execute function private.live_changed()',
                   t || '_live', t);
  end loop;
end $$;

-- The account: suspended, restored or deleted, the member's own topic hears it
-- at once; a suspension also ends their sessions.
create or replace function private.live_account_changed()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    perform private.live_send('user:' || old.id, jsonb_build_object('status', 'deleted'), 'account');
    return null;
  end if;
  if new.status is distinct from old.status then
    perform private.live_send('user:' || new.id, jsonb_build_object('status', new.status), 'account');
    if new.status = 'suspended' then
      begin
        delete from auth.sessions where user_id = new.id;
      exception when others then
        -- Without access to Auth's tables the sign-in ban and the signal still apply.
        null;
      end;
    end if;
  end if;
  return null;
end $$;

drop trigger if exists profiles_account_live on public.profiles;
create trigger profiles_account_live after update of status or delete on public.profiles
  for each row execute function private.live_account_changed();
