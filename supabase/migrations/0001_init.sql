-- Kolkata Rent Finder: core schema
-- Apply in the Supabase dashboard (SQL editor) or with `supabase db push`.

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------- admins
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade
);
alter table public.admins enable row level security;
-- nobody reads/writes admins through the API; manage it from the dashboard.

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.admins where user_id = auth.uid());
$$;

-- ---------------------------------------------------------------- listings
create table if not exists public.listings (
  id            uuid primary key default gen_random_uuid(),
  source        text not null check (source in ('magicbricks','squareyards','telegram','community','facebook','link')),
  source_id     text not null default gen_random_uuid()::text,
  source_url    text,
  kind          text not null check (kind in ('rk','1bhk','2bhk','3bhk','4bhk','pg','shared','house')),
  rent          integer not null check (rent between 500 and 5000000),
  rent_max      integer check (rent_max is null or rent_max >= rent),
  deposit       integer check (deposit is null or deposit >= 0),
  area_slug     text,
  locality      text check (char_length(locality) <= 120),
  lat           double precision check (lat is null or lat between 21 and 24),
  lng           double precision check (lng is null or lng between 87 and 89.5),
  furnishing    text check (furnishing in ('unfurnished','semi','full')),
  gender        text check (gender in ('any','male','female')),
  tenant_pref   text check (tenant_pref in ('any','family','bachelors')),
  poster_kind   text check (poster_kind in ('owner','agent','tenant','operator')),
  size_sqft     integer check (size_sqft is null or size_sqft between 50 and 20000),
  food_included boolean,
  title         text not null check (char_length(title) <= 160),
  notes         text check (char_length(notes) <= 1500),
  available_from date,
  posted_at     timestamptz,
  first_seen_at timestamptz not null default now(),
  last_seen_at  timestamptz not null default now(),
  expires_at    timestamptz not null default now() + interval '30 days',
  status        text not null default 'active' check (status in ('active','taken','hidden')),
  report_count  integer not null default 0,
  created_by    uuid references auth.users (id) on delete cascade,
  unique (source, source_id)
);

create index if not exists listings_browse_idx on public.listings (status, expires_at, kind, rent);
create index if not exists listings_area_idx on public.listings (area_slug);
create index if not exists listings_owner_idx on public.listings (created_by);

alter table public.listings enable row level security;

create policy "public can read live listings" on public.listings for select
  using ((status = 'active' and expires_at > now()) or created_by = auth.uid() or public.is_admin());

create policy "signed-in users add their own posts" on public.listings for insert to authenticated
  with check (created_by = auth.uid() and source in ('community','facebook','link'));

create policy "owners edit their posts" on public.listings for update to authenticated
  using (created_by = auth.uid() or public.is_admin())
  with check (created_by = auth.uid() or public.is_admin());

create policy "owners delete their posts" on public.listings for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

-- Guard columns users must not control, and cap active posts per user.
create or replace function public.guard_listing() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin()
     or current_setting('app.bypass_guard', true) = 'on' then
    return new;  -- service role (collector), admin, or the report trigger
  end if;
  if tg_op = 'INSERT' then
    new.report_count := 0;
    new.status := 'active';
    new.first_seen_at := now();
    new.last_seen_at := now();
    new.posted_at := now();
    new.expires_at := now() + interval '30 days';
    if (select count(*) from public.listings
        where created_by = auth.uid() and status = 'active' and expires_at > now()) >= 5 then
      raise exception 'You can have at most 5 active posts. Mark one as taken first.';
    end if;
  else
    new.source := old.source;
    new.source_id := old.source_id;
    new.created_by := old.created_by;
    new.report_count := old.report_count;
    new.first_seen_at := old.first_seen_at;
    new.posted_at := old.posted_at;
    if old.status = 'hidden' then new.status := 'hidden'; end if;
    if new.status = 'hidden' and old.status <> 'hidden' then new.status := old.status; end if;
    -- renew: owners may push expiry up to 30 days from now, never beyond
    if new.expires_at > now() + interval '30 days' then new.expires_at := now() + interval '30 days'; end if;
  end if;
  return new;
end $$;

drop trigger if exists guard_listing on public.listings;
create trigger guard_listing before insert or update on public.listings
  for each row execute function public.guard_listing();

-- ---------------------------------------------------------------- contacts (kept out of public reads)
create table if not exists public.listing_contacts (
  listing_id uuid primary key references public.listings (id) on delete cascade,
  contact    text not null check (char_length(contact) between 6 and 40)
);
alter table public.listing_contacts enable row level security;

create policy "owners manage their contact" on public.listing_contacts for all to authenticated
  using (exists (select 1 from public.listings l where l.id = listing_id and l.created_by = auth.uid()))
  with check (exists (select 1 from public.listings l where l.id = listing_id and l.created_by = auth.uid()));

-- Reveal a contact one listing at a time (no bulk select for scrapers).
create or replace function public.reveal_contact(p_listing uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.contact from public.listing_contacts c
  join public.listings l on l.id = c.listing_id
  where c.listing_id = p_listing and l.status = 'active' and l.expires_at > now();
$$;
grant execute on function public.reveal_contact(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- reports
create table if not exists public.reports (
  listing_id uuid not null references public.listings (id) on delete cascade,
  reporter   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason     text not null check (reason in ('taken','fake','broker','wrong','spam','other')),
  created_at timestamptz not null default now(),
  primary key (listing_id, reporter)
);
alter table public.reports enable row level security;

create policy "signed-in users report" on public.reports for insert to authenticated
  with check (reporter = auth.uid());
create policy "admins read reports" on public.reports for select using (public.is_admin());

create or replace function public.apply_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.bypass_guard', 'on', true);
  update public.listings
     set report_count = report_count + 1,
         status = case when report_count + 1 >= 3 then 'hidden' else status end
   where id = new.listing_id;
  perform set_config('app.bypass_guard', 'off', true);
  return new;
end $$;

drop trigger if exists apply_report on public.reports;
create trigger apply_report after insert on public.reports
  for each row execute function public.apply_report();

-- ---------------------------------------------------------------- collector health
create table if not exists public.source_runs (
  id          bigserial primary key,
  source      text not null,
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  ok          boolean,
  fetched     integer default 0,
  upserted    integer default 0,
  error       text
);
alter table public.source_runs enable row level security;
create policy "anyone can read collector health" on public.source_runs for select using (true);

-- ---------------------------------------------------------------- stats for area pages
create or replace function public.area_rent_stats()
returns table (area_slug text, kind text, listings bigint, p25 integer, median integer, p75 integer)
language sql stable as $$
  select area_slug, kind, count(*),
         percentile_disc(0.25) within group (order by rent),
         percentile_disc(0.5)  within group (order by rent),
         percentile_disc(0.75) within group (order by rent)
  from public.listings
  where status = 'active' and expires_at > now() and area_slug is not null
  group by area_slug, kind;
$$;
grant execute on function public.area_rent_stats() to anon, authenticated;

-- ---------------------------------------------------------------- cleanup (requires pg_cron: Dashboard > Database > Extensions)
-- select cron.schedule('purge-expired-listings', '0 3 * * 0',
--   $$delete from public.listings where expires_at < now() - interval '7 days'$$);
