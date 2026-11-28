-- The app is read-only: no sign-in, no posting, reviews or reports. Run after 0008.
--
-- Visitors (anon) and any signed-in user (authenticated) may only read. Only the collector,
-- which uses the secret key (service_role), writes. The tables for posts, reviews, reports,
-- visit feedback, charges and photos stay in place, empty and unused, so nothing breaks if
-- they are ever wanted again.

revoke insert, update, delete, truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke insert, update, delete, truncate on tables from anon, authenticated;

-- Photo uploads went to this bucket; nobody but the service role may write to it now.
drop policy if exists "owners upload photos for their posts" on storage.objects;
drop policy if exists "owners remove their photos" on storage.objects;
