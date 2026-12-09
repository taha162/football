-- =============================================================================
-- Deposit methods: how a member pays a venue's deposit (a fixed amount, set
-- in platform_settings), shown the way Iraqi transfers work.
--
-- * The venue's owners or managers set a card number (with the holder's
--   name) and/or a Zain Cash number with the wallet's QR code picture. These
--   are meant to be seen by anyone booking, like deposit_instructions already is.
-- * The member transfers, then uploads a screenshot of the receipt. Only they
--   and the venue's staff can open it.
--
-- Nothing existing changes: report_booking_deposit (a typed reference) keeps
-- working; submit_booking_deposit adds the receipt and reports it through it.
-- Safe to run twice.
-- =============================================================================

alter table public.venues
  add column if not exists deposit_card_number text,
  add column if not exists deposit_card_holder text,
  add column if not exists deposit_zaincash_number text,
  add column if not exists deposit_qr_path text;

alter table public.venues drop constraint if exists venues_deposit_card_number_check;
alter table public.venues add constraint venues_deposit_card_number_check
  check (deposit_card_number is null or deposit_card_number ~ '^[0-9]{6,24}$') not valid;
alter table public.venues validate constraint venues_deposit_card_number_check;
alter table public.venues drop constraint if exists venues_deposit_card_holder_check;
alter table public.venues add constraint venues_deposit_card_holder_check
  check (deposit_card_holder is null or char_length(deposit_card_holder) between 2 and 80) not valid;
alter table public.venues validate constraint venues_deposit_card_holder_check;
alter table public.venues drop constraint if exists venues_deposit_zaincash_number_check;
alter table public.venues add constraint venues_deposit_zaincash_number_check
  check (deposit_zaincash_number is null or deposit_zaincash_number ~ '^[0-9]{10,15}$') not valid;
alter table public.venues validate constraint venues_deposit_zaincash_number_check;
alter table public.venues drop constraint if exists venues_deposit_qr_path_check;
alter table public.venues add constraint venues_deposit_qr_path_check
  check (deposit_qr_path is null or deposit_qr_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$') not valid;
alter table public.venues validate constraint venues_deposit_qr_path_check;

alter table public.bookings add column if not exists deposit_receipt_path text;
alter table public.bookings drop constraint if exists bookings_deposit_receipt_path_check;
alter table public.bookings add constraint bookings_deposit_receipt_path_check
  check (deposit_receipt_path is null or deposit_receipt_path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}\.(jpg|png|webp)$') not valid;
alter table public.bookings validate constraint bookings_deposit_receipt_path_check;

-- Two buckets: the QR codes (public, like venue photos: they are shown to
-- everyone booking) and the receipts (private).
do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'buckets') then
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('venue-deposit-qr', 'venue-deposit-qr', true, 2097152, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = true, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
    insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
    values ('deposit-receipts', 'deposit-receipts', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
    on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
  end if;
end $$;

-- Who may see a booking's receipt: whoever booked, and the venue's staff.
create or replace function private.can_see_deposit_receipt(p_booking uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bookings b
     where b.id = p_booking
       and (b.requested_by = (select auth.uid()) or private.is_venue_staff(b.venue_id))
  );
$$;
revoke all on function private.can_see_deposit_receipt(uuid) from public;
grant execute on function private.can_see_deposit_receipt(uuid) to authenticated;

-- Who may upload one: whoever booked, while the deposit is still awaited.
create or replace function private.can_upload_deposit_receipt(p_booking uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.bookings b
     where b.id = p_booking and b.requested_by = (select auth.uid())
       and b.status = 'requested' and b.deposit_status = 'pending'
  );
$$;
revoke all on function private.can_upload_deposit_receipt(uuid) from public;
grant execute on function private.can_upload_deposit_receipt(uuid) to authenticated;

do $$
begin
  if exists (select 1 from information_schema.tables where table_schema = 'storage' and table_name = 'objects') then
    drop policy if exists "venue_deposit_qr_write" on storage.objects;
    drop policy if exists "venue_deposit_qr_modify" on storage.objects;
    drop policy if exists "venue_deposit_qr_delete" on storage.objects;
    drop policy if exists "deposit_receipts_read" on storage.objects;
    drop policy if exists "deposit_receipts_write" on storage.objects;
    execute $p$
      create policy "venue_deposit_qr_write" on storage.objects for insert to authenticated
        with check (bucket_id = 'venue-deposit-qr' and private.can_manage_venue(private.try_uuid((storage.foldername(name))[1])))
    $p$;
    execute $p$
      create policy "venue_deposit_qr_modify" on storage.objects for update to authenticated
        using (bucket_id = 'venue-deposit-qr' and private.can_manage_venue(private.try_uuid((storage.foldername(name))[1])))
    $p$;
    execute $p$
      create policy "venue_deposit_qr_delete" on storage.objects for delete to authenticated
        using (bucket_id = 'venue-deposit-qr' and private.can_manage_venue(private.try_uuid((storage.foldername(name))[1])))
    $p$;
    execute $p$
      create policy "deposit_receipts_read" on storage.objects for select to authenticated
        using (bucket_id = 'deposit-receipts' and private.can_see_deposit_receipt(private.try_uuid((storage.foldername(name))[1])))
    $p$;
    execute $p$
      create policy "deposit_receipts_write" on storage.objects for insert to authenticated
        with check (bucket_id = 'deposit-receipts' and private.can_upload_deposit_receipt(private.try_uuid((storage.foldername(name))[1])))
    $p$;
  end if;
end $$;

-- Owners and managers: the card, the Zain Cash wallet and its QR picture
-- (a stored file in the venue's folder). Empty clears a field. When the
-- venue has no written instructions yet, short ones are made from these, so
-- the rule "a deposit needs a way to pay it" holds as before.
create or replace function public.set_venue_deposit_methods(
  p_venue_id uuid,
  p_card_number text default null,
  p_card_holder text default null,
  p_zaincash_number text default null,
  p_qr_path text default null
) returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_card text := nullif(regexp_replace(coalesce(p_card_number, ''), '[^0-9]', '', 'g'), '');
  v_holder text := nullif(btrim(coalesce(p_card_holder, '')), '');
  v_zain text := nullif(regexp_replace(coalesce(p_zaincash_number, ''), '[^0-9]', '', 'g'), '');
  v_qr text := nullif(btrim(coalesce(p_qr_path, '')), '');
  v_text text;
begin
  perform private.require_venue_role(p_venue_id, v_uid, true);
  if v_card is not null and v_card !~ '^[0-9]{6,24}$' then
    raise exception 'invalid_card_number' using errcode = '22023';
  end if;
  if v_holder is not null and char_length(v_holder) > 80 then
    raise exception 'too_long' using errcode = '22023';
  end if;
  if v_zain is not null and v_zain !~ '^[0-9]{10,15}$' then
    raise exception 'invalid_phone' using errcode = '22023';
  end if;
  if v_qr is not null and (
       v_qr !~ ('^' || p_venue_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
       or not exists (select 1 from storage.objects o where o.bucket_id = 'venue-deposit-qr' and o.name = v_qr)) then
    raise exception 'invalid_image' using errcode = '22023';
  end if;
  update public.venues
     set deposit_card_number = v_card, deposit_card_holder = v_holder,
         deposit_zaincash_number = v_zain, deposit_qr_path = v_qr
   where id = p_venue_id;
  if v_card is not null or v_zain is not null then
    v_text := concat_ws(' ',
      case when v_card is not null then 'حوّل العربون على البطاقة ' || v_card || coalesce(' (' || v_holder || ')', '') || '.' end,
      case when v_zain is not null then 'أو على زين كاش ' || v_zain || '.' end,
      'ثم ارفع صورة الوصل.');
    update public.venues set deposit_instructions = left(v_text, 500)
     where id = p_venue_id and coalesce(btrim(deposit_instructions), '') = '';
  end if;
  perform private.audit('venue.deposit_methods_updated', 'venue', p_venue_id::text);
end $$;

-- The member sends the deposit with a screenshot of the transfer (and
-- optionally a reference): reported exactly as report_booking_deposit does.
create or replace function public.submit_booking_deposit(p_booking_id uuid, p_receipt_path text, p_reference text default null)
returns void language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_path text := nullif(btrim(coalesce(p_receipt_path, '')), '');
begin
  if v_path is null
     or v_path !~ ('^' || p_booking_id::text || '/[0-9a-f-]{36}\.(jpg|png|webp)$')
     or not exists (select 1 from storage.objects o where o.bucket_id = 'deposit-receipts' and o.name = v_path) then
    raise exception 'invalid_image' using errcode = '22023';
  end if;
  -- Checks the booking is the caller's and still awaits its deposit, then reports it.
  perform public.report_booking_deposit(p_booking_id, coalesce(nullif(btrim(coalesce(p_reference, '')), ''), 'صورة الوصل'));
  update public.bookings set deposit_receipt_path = v_path where id = p_booking_id and requested_by = v_uid;
end $$;

revoke all on function public.set_venue_deposit_methods(uuid, text, text, text, text) from public, anon;
grant execute on function public.set_venue_deposit_methods(uuid, text, text, text, text) to authenticated;
revoke all on function public.submit_booking_deposit(uuid, text, text) from public, anon;
grant execute on function public.submit_booking_deposit(uuid, text, text) to authenticated;
