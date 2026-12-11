-- Venues listed by how often they are booked: a count kept on the venue.
--
-- bookings_count is the venue's bookings that took place or are to take place
-- (confirmed or completed; a member's or one the venue entered, never a time
-- the venue blocked). A trigger keeps it as bookings change status, so the
-- list orders by a column (and its index) instead of counting millions of
-- bookings on every page.
--
-- Members can't write it: venues have no update policy, so only the database's
-- own functions change a venue's row.

alter table public.venues add column if not exists bookings_count integer not null default 0;

create or replace function private.counts_as_booked(p_kind public.booking_kind, p_status public.booking_status)
returns boolean language sql immutable set search_path = '' as $$
  select p_kind <> 'block' and p_status in ('confirmed', 'completed')
$$;

create or replace function private.venue_bookings_count()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_was boolean := tg_op <> 'INSERT' and private.counts_as_booked(old.kind, old.status);
  v_is boolean := tg_op <> 'DELETE' and private.counts_as_booked(new.kind, new.status);
begin
  if tg_op = 'UPDATE' and v_was and v_is and old.venue_id = new.venue_id then
    return null;
  end if;
  if v_was then
    update public.venues set bookings_count = greatest(bookings_count - 1, 0) where id = old.venue_id;
  end if;
  if v_is then
    update public.venues set bookings_count = bookings_count + 1 where id = new.venue_id;
  end if;
  return null;
end $$;

drop trigger if exists bookings_venue_count on public.bookings;
create trigger bookings_venue_count
  after insert or delete or update of status, kind, venue_id on public.bookings
  for each row execute function private.venue_bookings_count();

-- The counts so far.
update public.venues v set bookings_count = c.n
from (
  select venue_id, count(*)::int as n
  from public.bookings
  where private.counts_as_booked(kind, status)
  group by venue_id
) c
where c.venue_id = v.id and v.bookings_count is distinct from c.n;

-- The list: visible venues, most booked first.
create index if not exists venues_by_bookings on public.venues (bookings_count desc, name, id) where not is_hidden;
