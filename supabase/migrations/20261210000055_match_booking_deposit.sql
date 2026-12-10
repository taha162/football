-- =============================================================================
-- A match at a venue books the venue (0055; after 0013 and 0052).
--
-- Choosing a venue and a court for a new match sends the venue a booking
-- request at once (its staff are notified) and holds the time, without a
-- deposit yet. The deposit (the usual 5,000) falls due:
--   * when the match fills: until 12 hours before it starts, or one hour from
--     then when the match is closer than that;
--   * 6 hours before the start when it isn't full yet: within the hour.
-- The organizer is notified (booking_deposit_due) and pays as for any booking
-- (submit_booking_deposit, 0052). Unpaid by then, the booking lapses and the
-- match is cancelled for everyone.
--
-- - bookings.for_match marks these requests.
-- - request_match_booking(match): the organizer, right after create_match.
-- - match_deposit_jobs(): the 6-hours step, run by the site's scheduled job.
--
-- Adds a column, functions and triggers; changes no existing data. Safe to run twice.
-- =============================================================================

alter table public.bookings add column if not exists for_match boolean not null default false;

-- The deposit falls due now: the booking's hold shortens to the deadline and
-- the organizer is told (once per booking).
create or replace function private.match_deposit_due(p_match uuid, p_deadline timestamptz)
returns void language plpgsql security definer set search_path = '' as $$
declare
  m public.matches%rowtype;
  b public.bookings%rowtype;
  v_deadline timestamptz;
begin
  select * into m from public.matches where id = p_match;
  if not found or m.booking_id is null or m.status in ('cancelled', 'completed') then
    return;
  end if;
  select * into b from public.bookings where id = m.booking_id for update;
  if not found or not b.for_match or b.status <> 'requested' or b.deposit_status is distinct from 'pending' then
    return;
  end if;
  v_deadline := least(coalesce(b.expires_at, m.starts_at), m.starts_at, p_deadline);
  update public.bookings set expires_at = v_deadline where id = b.id;
  perform private.notify(b.requested_by, 'booking_deposit_due',
    jsonb_build_object('booking_id', b.id, 'match_id', m.id, 'match_title', m.title, 'venue_id', b.venue_id,
                       'venue_name', (select name from public.venues where id = b.venue_id),
                       'starts_at', b.starts_at, 'pay_by_at', v_deadline, 'amount', b.deposit_amount),
    'booking_deposit_due:' || b.id);
end $$;

-- The match just filled: pay by 12 hours before it, or within the hour when it is closer.
create or replace function private.match_filled_deposit()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.status = 'full' and old.status is distinct from 'full' and new.booking_id is not null then
    perform private.match_deposit_due(new.id, greatest(new.starts_at - interval '12 hours', now() + interval '1 hour'));
  end if;
  return null;
end $$;
drop trigger if exists matches_filled_deposit on public.matches;
create trigger matches_filled_deposit after update of status on public.matches
  for each row execute function private.match_filled_deposit();

-- A match's booking lapsed with its deposit unpaid: the match is off.
create or replace function private.match_booking_lapsed()
returns trigger language plpgsql security definer set search_path = '' as $$
declare m public.matches%rowtype;
begin
  if new.status = 'expired' and old.status = 'requested' and old.for_match and old.deposit_status = 'pending' and new.match_id is not null then
    select * into m from public.matches where id = new.match_id;
    if found and m.booking_id = new.id and m.status not in ('cancelled', 'completed', 'in_progress') then
      -- In the organizer's name (it was theirs to pay); they are told too, as the
      -- cancelling one is otherwise skipped.
      perform private.cancel_match_internal(m.id, m.organizer_id, 'لم يُدفع عربون الملعب في وقته');
      perform private.notify(m.organizer_id, 'match_cancelled',
        jsonb_build_object('match_id', m.id, 'match_title', m.title, 'starts_at', m.starts_at, 'reason', 'لم يُدفع عربون الملعب في وقته'),
        'match_cancelled:' || m.id);
    end if;
  end if;
  return null;
end $$;
drop trigger if exists bookings_match_lapsed on public.bookings;
create trigger bookings_match_lapsed after update of status on public.bookings
  for each row execute function private.match_booking_lapsed();

-- The organizer, after creating a match with a venue and a court: the venue's
-- booking request, held without a deposit for now. Returns the booking.
create or replace function public.request_match_booking(p_match_id uuid)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  m public.matches%rowtype;
  v record;
  v_venue public.venues%rowtype;
  v_tz text;
  v_booking public.bookings%rowtype;
  v_deposit bigint;
begin
  select * into m from public.matches where id = p_match_id;
  if not found then
    raise exception 'match_not_found' using errcode = 'P0002';
  end if;
  if not private.is_match_organizer(p_match_id, v_uid) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if m.status in ('completed', 'cancelled') then
    raise exception 'match_not_editable' using errcode = 'P0001';
  end if;
  if m.venue_id is null or m.field_id is null then
    raise exception 'field_required' using errcode = '22023';
  end if;
  -- Asked twice (a retry): the same booking.
  if m.booking_id is not null then
    return jsonb_build_object('booking_id', m.booking_id, 'status', (select status from public.bookings where id = m.booking_id));
  end if;
  select c.timezone into v_tz from public.venues ve join public.cities c on c.id = ve.city_id where ve.id = m.venue_id;
  select * into v from private.validate_booking_slot(
    m.field_id, m.starts_at at time zone v_tz, (extract(epoch from (m.ends_at - m.starts_at)) / 60)::int, true);
  select * into v_venue from public.venues where id = v.venue_id;
  if v_venue.booking_mode <> 'platform' then
    raise exception 'venue_not_bookable' using errcode = 'P0001';
  end if;
  if v_venue.verification_status <> 'verified' then
    raise exception 'venue_not_verified' using errcode = 'P0001';
  end if;
  v_deposit := private.deposit_for(v.price);
  perform private.lock_field(m.field_id);
  perform private.release_expired_holds(m.field_id);
  perform private.rate_limit(v_uid, 'booking_request', 20, interval '1 day');
  if not private.slot_is_free(m.field_id, v.starts_at, v.occupied_until) then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end if;
  begin
    insert into public.bookings (venue_id, field_id, kind, requested_by, created_by, starts_at, ends_at, occupied_until,
                                 status, price_total, currency, expires_at, deposit_amount, deposit_status, for_match)
    values (v.venue_id, m.field_id, 'customer', v_uid, v_uid, v.starts_at, v.ends_at, v.occupied_until,
            'requested', v.price, v.currency,
            -- Held until the match starts; the deposit's deadline shortens it.
            v.starts_at,
            nullif(v_deposit, 0), case when v_deposit > 0 then 'pending'::public.deposit_status end, true)
    returning * into v_booking;
  exception when exclusion_violation then
    raise exception 'slot_unavailable' using errcode = 'P0001';
  end;
  perform private.link_booking_to_match(v_booking.id, p_match_id, v_uid);
  perform private.notify_venue_staff(v.venue_id, 'booking_requested',
    jsonb_build_object('booking_id', v_booking.id, 'venue_id', v.venue_id, 'venue_name', v_venue.name, 'starts_at', v.starts_at,
                       'user_name', (select display_name from public.profiles where id = v_uid)),
    'booking_new:' || v_booking.id);
  -- Full already, or starting within 6 hours: the deposit is due now.
  if (select status from public.matches where id = p_match_id) = 'full' then
    perform private.match_deposit_due(p_match_id, greatest(m.starts_at - interval '12 hours', now() + interval '1 hour'));
  elsif m.starts_at <= now() + interval '6 hours' then
    perform private.match_deposit_due(p_match_id, now() + interval '1 hour');
  end if;
  return jsonb_build_object('booking_id', v_booking.id, 'status', v_booking.status, 'price_total', v.price, 'currency', v.currency,
                            'deposit_amount', nullif(v_deposit, 0));
end $$;

-- The site's scheduled job: matches 6 hours away whose deposit isn't paid
-- and that didn't fill are asked for it now, within the hour.
create or replace function public.match_deposit_jobs()
returns jsonb language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_due int := 0;
begin
  for r in select m.id from public.matches m
             join public.bookings b on b.id = m.booking_id
            where b.for_match and b.status = 'requested' and b.deposit_status = 'pending'
              and m.status in ('open', 'confirmed') and m.starts_at <= now() + interval '6 hours' and m.starts_at > now()
              and (b.expires_at is null or b.expires_at > now() + interval '1 hour')
  loop
    perform private.match_deposit_due(r.id, now() + interval '1 hour');
    v_due := v_due + 1;
  end loop;
  return jsonb_build_object('deposit_due', v_due);
end $$;

revoke all on function private.match_deposit_due(uuid, timestamptz) from public, anon, authenticated;
revoke all on function private.match_filled_deposit() from public, anon, authenticated;
revoke all on function private.match_booking_lapsed() from public, anon, authenticated;
revoke all on function public.request_match_booking(uuid) from public, anon;
grant execute on function public.request_match_booking(uuid) to authenticated;
revoke all on function public.match_deposit_jobs() from public, anon, authenticated;
grant execute on function public.match_deposit_jobs() to service_role;
