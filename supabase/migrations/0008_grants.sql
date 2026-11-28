-- Table access for the Data API. Run after 0001 to 0007.
--
-- Older Supabase projects granted every new table in `public` to the API roles automatically.
-- Newer projects do not, so the collector got "403 Forbidden" and the app could not read
-- listings. Every table here has row-level security, so these grants only open the door:
-- the policies in 0001 to 0007 still decide who may read or change which rows.

grant usage on schema public to anon, authenticated, service_role;

grant all on all tables in schema public to service_role;
grant select, insert, update, delete on all tables in schema public to anon, authenticated;
grant usage, select on all sequences in schema public to anon, authenticated, service_role;

-- Tables added by later migrations get the same.
alter default privileges in schema public grant all on tables to service_role;
alter default privileges in schema public grant select, insert, update, delete on tables to anon, authenticated;
alter default privileges in schema public grant usage, select on sequences to anon, authenticated, service_role;
