-- The WhatsApp bot's link to the number, kept by the site (…0060).
--
-- Free hosts (Render) wipe the bot's disk at every restart, which would ask
-- for the QR code again each time. The bot now sends its session and queue
-- here, already encrypted with a key derived from its secret: the database
-- only ever holds ciphertext, and only the site's server (service role) may
-- read or write it, through the two functions below. One row.

create table if not exists private.wa_bot_state (
  id boolean primary key default true check (id),
  data text not null check (length(data) between 1 and 4000000),
  updated_at timestamptz not null default now()
);
alter table private.wa_bot_state enable row level security;
revoke all on table private.wa_bot_state from public, anon, authenticated;

create or replace function public.wa_bot_state_get()
returns table (data text, updated_at timestamptz)
language sql stable security definer set search_path = '' as $$
  select s.data, s.updated_at from private.wa_bot_state s where s.id;
$$;

create or replace function public.wa_bot_state_put(p_data text)
returns timestamptz
language plpgsql security definer set search_path = '' as $$
declare
  v_at timestamptz := now();
begin
  if p_data is null or length(p_data) < 1 or length(p_data) > 4000000 or p_data !~ '^[A-Za-z0-9+/]+={0,2}$' then
    raise exception 'invalid_state' using errcode = '22023';
  end if;
  insert into private.wa_bot_state (id, data, updated_at) values (true, p_data, v_at)
  on conflict (id) do update set data = excluded.data, updated_at = excluded.updated_at;
  return v_at;
end $$;

revoke all on function public.wa_bot_state_get() from public, anon, authenticated;
revoke all on function public.wa_bot_state_put(text) from public, anon, authenticated;
grant execute on function public.wa_bot_state_get() to service_role;
grant execute on function public.wa_bot_state_put(text) to service_role;
