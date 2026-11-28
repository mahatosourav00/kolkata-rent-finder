-- Area reviews from residents, "I visited" feedback on listings, and rent history for trends.
-- Run after 0001 and 0002.

-- ---------------------------------------------------------------- area reviews
-- One review per person per area. Every rating is 1 to 5 where 5 is always the good end
-- ("never waterlogged", "very safe at night"), and any rating may be skipped.
create table if not exists public.area_reviews (
  id           uuid primary key default gen_random_uuid(),
  area_slug    text not null check (char_length(area_slug) <= 60),
  user_id      uuid not null default auth.uid() references auth.users (id) on delete cascade,
  relation     text not null check (relation in ('live', 'lived', 'work', 'visit')),
  waterlogging smallint check (waterlogging between 1 and 5),
  safety       smallint check (safety between 1 and 5),
  power        smallint check (power between 1 and 5),
  water        smallint check (water between 1 and 5),
  transport    smallint check (transport between 1 and 5),
  noise        smallint check (noise between 1 and 5),
  network      smallint check (network between 1 and 5),
  tip          text check (char_length(tip) <= 400),
  status       text not null default 'active' check (status in ('active', 'hidden')),
  report_count integer not null default 0,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (area_slug, user_id),
  check (coalesce(waterlogging, safety, power, water, transport, noise, network) is not null or tip is not null)
);
create index if not exists area_reviews_area_idx on public.area_reviews (area_slug, status, created_at desc);
alter table public.area_reviews enable row level security;

create policy "anyone reads active reviews" on public.area_reviews for select
  using (status = 'active' or user_id = auth.uid() or public.is_admin());
create policy "signed-in users write their own review" on public.area_reviews for insert to authenticated
  with check (user_id = auth.uid());
create policy "authors edit their review" on public.area_reviews for update to authenticated
  using (user_id = auth.uid() or public.is_admin()) with check (user_id = auth.uid() or public.is_admin());
create policy "authors delete their review" on public.area_reviews for delete to authenticated
  using (user_id = auth.uid() or public.is_admin());

-- Authors can't un-hide their review or reset its reports; edits bump updated_at.
create or replace function public.guard_review() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if public.is_admin() or current_setting('app.bypass_guard', true) = 'on' then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.status := 'active';
    new.report_count := 0;
    new.created_at := now();
  else
    new.status := old.status;
    new.report_count := old.report_count;
    new.user_id := old.user_id;
    new.area_slug := old.area_slug;
    new.created_at := old.created_at;
  end if;
  new.updated_at := now();
  return new;
end $$;
drop trigger if exists guard_review on public.area_reviews;
create trigger guard_review before insert or update on public.area_reviews
  for each row execute function public.guard_review();

create table if not exists public.review_reports (
  review_id  uuid not null references public.area_reviews (id) on delete cascade,
  reporter   uuid not null default auth.uid() references auth.users (id) on delete cascade,
  reason     text not null check (reason in ('false', 'abusive', 'personal', 'spam', 'other')),
  created_at timestamptz not null default now(),
  primary key (review_id, reporter)
);
alter table public.review_reports enable row level security;
create policy "signed-in users report reviews" on public.review_reports for insert to authenticated
  with check (reporter = auth.uid());
create policy "admins read review reports" on public.review_reports for select using (public.is_admin());

create or replace function public.apply_review_report() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('app.bypass_guard', 'on', true);
  update public.area_reviews
     set report_count = report_count + 1,
         status = case when report_count + 1 >= 3 then 'hidden' else status end
   where id = new.review_id;
  perform set_config('app.bypass_guard', 'off', true);
  return new;
end $$;
drop trigger if exists apply_review_report on public.review_reports;
create trigger apply_review_report after insert on public.review_reports
  for each row execute function public.apply_review_report();

-- Averages per area, for area pages (only active reviews; counts per rating so a single
-- rating isn't presented as a verdict).
create or replace function public.area_review_summary(p_area text)
returns table (topic text, average numeric, ratings bigint)
language sql stable as $$
  select t.topic, round(avg(t.v)::numeric, 1), count(t.v)
  from public.area_reviews r,
       lateral (values ('waterlogging', r.waterlogging), ('safety', r.safety), ('power', r.power),
                       ('water', r.water), ('transport', r.transport), ('noise', r.noise), ('network', r.network)) as t(topic, v)
  where r.area_slug = p_area and r.status = 'active' and t.v is not null
  group by t.topic;
$$;
grant execute on function public.area_review_summary(text) to anon, authenticated;

-- ---------------------------------------------------------------- "I visited this listing"
create table if not exists public.visit_feedback (
  listing_id    uuid not null references public.listings (id) on delete cascade,
  user_id       uuid not null default auth.uid() references auth.users (id) on delete cascade,
  matched       boolean not null,          -- did the place match the post?
  broker_honest boolean,                   -- only asked when a broker was involved
  created_at    timestamptz not null default now(),
  primary key (listing_id, user_id)
);
alter table public.visit_feedback enable row level security;
create policy "signed-in users give feedback" on public.visit_feedback for insert to authenticated
  with check (user_id = auth.uid());
create policy "authors change their feedback" on public.visit_feedback for update to authenticated
  using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy "authors read their own feedback" on public.visit_feedback for select
  using (user_id = auth.uid() or public.is_admin());

-- Totals only: nobody can list who visited what.
create or replace function public.visit_summary(p_listing uuid)
returns table (visits bigint, matched bigint, broker_answers bigint, broker_honest bigint)
language sql stable security definer set search_path = public as $$
  select count(*), count(*) filter (where matched),
         count(broker_honest), count(*) filter (where broker_honest)
  from public.visit_feedback where listing_id = p_listing;
$$;
grant execute on function public.visit_summary(uuid) to anon, authenticated;

-- ---------------------------------------------------------------- rent history (trends)
create table if not exists public.rent_history (
  day       date not null,
  area_slug text not null,
  kind      text not null,
  listings  integer not null,
  p25       integer not null,
  median    integer not null,
  p75       integer not null,
  primary key (day, area_slug, kind)
);
alter table public.rent_history enable row level security;
create policy "anyone reads rent history" on public.rent_history for select using (true);

-- Called by the collector after each run (service role); keeps one row per area, type and day.
create or replace function public.record_rent_history() returns integer
language plpgsql security definer set search_path = public as $$
declare n integer;
begin
  insert into public.rent_history (day, area_slug, kind, listings, p25, median, p75)
  select current_date, s.area_slug, s.kind, s.listings, s.p25, s.median, s.p75
  from public.area_rent_stats() s
  on conflict (day, area_slug, kind) do update
    set listings = excluded.listings, p25 = excluded.p25, median = excluded.median, p75 = excluded.p75;
  get diagnostics n = row_count;
  return n;
end $$;
revoke execute on function public.record_rent_history() from public, anon, authenticated;
