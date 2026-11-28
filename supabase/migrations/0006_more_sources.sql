-- PropertyWala joins the collected sources. Run after 0001 to 0005.
alter table public.listings drop constraint if exists listings_source_check;
alter table public.listings add constraint listings_source_check
  check (source in ('magicbricks', 'squareyards', 'propertywala', 'telegram', 'community', 'facebook', 'link'));
