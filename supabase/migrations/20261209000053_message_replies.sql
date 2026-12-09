-- =============================================================================
-- Replies: a message can answer an earlier one in the same conversation
-- (swipe a message in the app to reply to it). The reply keeps a link to the
-- message it answers; if that one is ever removed for good the link clears.
--
-- send_message is unchanged (the site and older apps keep using it);
-- send_reply sends through it and records what it answers, in one step.
-- Safe to run twice.
-- =============================================================================

alter table public.messages add column if not exists reply_to_id bigint references public.messages(id) on delete set null;
-- Only replies are indexed (for the foreign key's deletes), not every message.
create index if not exists messages_reply_to_idx on public.messages (reply_to_id) where reply_to_id is not null;

create or replace function public.send_reply(p_conversation_id uuid, p_body text, p_reply_to_id bigint)
returns bigint language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := private.require_user();
  v_id bigint;
begin
  if p_reply_to_id is null or not exists (
       select 1 from public.messages m
        where m.id = p_reply_to_id and m.conversation_id = p_conversation_id and m.deleted_at is null) then
    raise exception 'message_not_found' using errcode = 'P0002';
  end if;
  -- Membership, locks, blocks, limits and notifications: as for any message.
  v_id := public.send_message(p_conversation_id, p_body);
  update public.messages set reply_to_id = p_reply_to_id where id = v_id and sender_id = v_uid;
  return v_id;
end $$;

revoke all on function public.send_reply(uuid, text, bigint) from public, anon;
grant execute on function public.send_reply(uuid, text, bigint) to authenticated;
