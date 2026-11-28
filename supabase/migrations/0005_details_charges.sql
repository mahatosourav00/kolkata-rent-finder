-- Fuller listing details from the portals, and charges visitors were actually asked to pay.
-- Run after 0001 to 0004.

-- ---------------------------------------------------------------- details
-- Facts beyond the basics: floor, bathrooms, maintenance, amenities, nearby landmarks,
-- portal photo links, and terms read from the description ("No brokerage", "Lock-in 11 months").
alter table public.listings add column if not exists details jsonb not null default '{}'::jsonb;
alter table public.listings drop constraint if exists listings_details_size;
alter table public.listings add constraint listings_details_size check (pg_column_size(details) < 16000);

-- People's own posts can add details, but never photo links (their photos go through
-- listing_photos and storage, so nobody can point a post at an outside image).
create or replace function public.guard_details() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.is_admin()
     and coalesce(current_setting('app.bypass_guard', true), '') <> 'on' then
    new.details := coalesce(new.details, '{}'::jsonb) - 'photos' - 'society_photos';
  end if;
  return new;
end $$;
drop trigger if exists guard_details on public.listings;
create trigger guard_details before insert or update on public.listings
  for each row execute function public.guard_details();

-- ---------------------------------------------------------------- charges people were asked to pay
create table if not exists public.charge_reports (
  listing_id      uuid not null references public.listings (id) on delete cascade,
  user_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  brokerage       integer check (brokerage between 0 and 1000000),
  deposit_months  numeric(3, 1) check (deposit_months between 0 and 24),
  maintenance     integer check (maintenance between 0 and 100000),
  electricity_rate numeric(4, 2) check (electricity_rate between 0 and 50),
  lock_in_months  smallint check (lock_in_months between 0 and 36),
  other_note      text check (char_length(other_note) <= 160),
  created_at      timestamptz not null default now(),
  primary key (listing_id, user_id),
  check (coalesce(brokerage, deposit_months, maintenance, electricity_rate, lock_in_months) is not null or other_note is not null)
);
alter table public.charge_reports enable row level security;
create policy "signed-in users report charges" on public.charge_reports for insert to authenticated
  with check (user_id = auth.uid());
create policy "authors change their charge report" on public.charge_reports for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "authors read their own charge report" on public.charge_reports for select
  using (user_id = auth.uid() or public.is_admin());

-- Middle values and counts only; nobody can list who reported what.
create or replace function public.charge_summary(p_listing uuid)
returns table (reports bigint, brokerage integer, brokerage_n bigint, deposit_months numeric, deposit_n bigint,
               maintenance integer, maintenance_n bigint, electricity_rate numeric, electricity_n bigint,
               lock_in_months integer, lock_in_n bigint)
language sql stable security definer set search_path = public as $$
  select count(*),
         percentile_disc(0.5) within group (order by brokerage), count(brokerage),
         percentile_disc(0.5) within group (order by deposit_months), count(deposit_months),
         percentile_disc(0.5) within group (order by maintenance), count(maintenance),
         percentile_disc(0.5) within group (order by electricity_rate), count(electricity_rate),
         percentile_disc(0.5) within group (order by lock_in_months), count(lock_in_months)
  from public.charge_reports where listing_id = p_listing;
$$;
grant execute on function public.charge_summary(uuid) to anon, authenticated;

-- Area-wide typical electricity rate and brokerage share, for area pages.
create or replace function public.area_charge_summary(p_area text)
returns table (reports bigint, electricity_rate numeric, electricity_n bigint, brokerage_share numeric, brokerage_n bigint)
language sql stable security definer set search_path = public as $$
  select count(*),
         percentile_disc(0.5) within group (order by c.electricity_rate), count(c.electricity_rate),
         round(percentile_disc(0.5) within group (order by c.brokerage::numeric / nullif(l.rent, 0)), 2),
         count(c.brokerage)
  from public.charge_reports c join public.listings l on l.id = c.listing_id
  where l.area_slug = p_area;
$$;
grant execute on function public.area_charge_summary(text) to anon, authenticated;
