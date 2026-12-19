-- =============================================================================
-- Wrong passwords stop the device that types them, not the account's owner
-- (0063; after 0021 and 0032).
--
-- Five wrong passwords on one account used to stop every sign-in to it for 15
-- minutes, the right password included, from anywhere: anyone who knew a
-- member's e-mail or number could keep them out. Now:
--
-- - auth.signin_failures_per_account_device (new, 5): five wrong passwords
--   on one account from one device (address) stop that device for 15
--   minutes, and admins are alerted, as before.
-- - auth.signin_failures_per_account (5 -> 30): guesses spread over many
--   devices still stop the account, past 30 in 15 minutes.
--
-- The per-account value changes only where it is still the earlier default
-- (an admin's own choice stays). Admins change both under Administration >
-- Settings. Changes no other data. Safe to run twice.
-- =============================================================================

insert into public.platform_settings (key, value, description, is_public) values
  ('auth.signin_failures_per_account_device', '5',
   'Failed sign-ins allowed on one account from one device (IP address) in 15 minutes; then that device waits, and admins are alerted. The owner can still sign in from their own device.',
   false)
on conflict (key) do nothing;

update public.platform_settings
   set value = '30'::jsonb,
       description = 'Failed sign-ins allowed on one account from all devices together in 15 minutes; then every device waits, and admins are alerted.'
 where key = 'auth.signin_failures_per_account' and value = '5'::jsonb;
