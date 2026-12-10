-- =============================================================================
-- Calls ring on a phone whose app is closed (0054; after 0051).
--
-- - push_devices takes a third kind of phone: 'ios_voip', an iPhone's PushKit
--   (VoIP) token. Apple wakes the app with it and the app shows the phone's
--   own incoming-call screen (CallKit), as WhatsApp's calls do. The same
--   iPhone also keeps its ordinary 'ios' token for notifications.
-- - private.push_outbox takes two more kinds, filled by a trigger on calls:
--     * 'call': a call starts ringing, for the person called;
--     * 'call_end': a call stops ringing before it was answered here
--       (cancelled, declined, missed, answered on another device). Only
--       Android phones get it: an iPhone woken by the call already follows
--       the call itself, and Apple allows a VoIP push only for a new call.
-- - The site sends them (src/server/push.ts): a VoIP push to iPhones, a data
--   message of high priority to Android phones. A call more than a minute old
--   is not sent.
--
-- Changes no existing data. Safe to run twice.
-- =============================================================================

alter table public.push_devices drop constraint if exists push_devices_platform_check;
alter table public.push_devices add constraint push_devices_platform_check
  check (platform in ('android', 'ios', 'ios_voip'));

alter table private.push_outbox drop constraint if exists push_outbox_kind_check;
alter table private.push_outbox add constraint push_outbox_kind_check
  check (kind in ('notification', 'message', 'call', 'call_end'));

-- The app, after sign-in: this phone receives this member's notifications
-- (and, for 'ios_voip', their calls). Up to 10 tokens per member.
create or replace function public.register_push_device(p_token text, p_platform text)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user(false);
  v_token text := btrim(coalesce(p_token, ''));
begin
  if char_length(v_token) not between 20 and 4096 or p_platform not in ('android', 'ios', 'ios_voip') then
    raise exception 'invalid_device' using errcode = '22023';
  end if;
  insert into public.push_devices (token, user_id, platform) values (v_token, v_uid, p_platform)
  on conflict (token) do update set user_id = excluded.user_id, platform = excluded.platform, last_seen_at = now();
  delete from public.push_devices
   where user_id = v_uid
     and token not in (select token from public.push_devices where user_id = v_uid order by last_seen_at desc limit 10);
end $$;

create or replace function private.queue_call_push()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'INSERT' then
    if new.status = 'ringing' and exists (select 1 from public.push_devices d where d.user_id = new.callee_id) then
      insert into private.push_outbox (user_id, kind, ref) values (new.callee_id, 'call', new.id::text);
    end if;
  elsif old.status = 'ringing' and new.status <> 'ringing'
        and exists (select 1 from public.push_devices d where d.user_id = new.callee_id and d.platform = 'android') then
    insert into private.push_outbox (user_id, kind, ref) values (new.callee_id, 'call_end', new.id::text);
  end if;
  return null;
end $$;
drop trigger if exists calls_push on public.calls;
create trigger calls_push after insert or update of status on public.calls
  for each row execute function private.queue_call_push();

revoke all on function private.queue_call_push() from public, anon, authenticated;
revoke all on function public.register_push_device(text, text) from public, anon;
grant execute on function public.register_push_device(text, text) to authenticated;
