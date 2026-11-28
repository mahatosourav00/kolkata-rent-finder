-- Distances to the nearest metro, railway station and hospital (from OpenStreetMap, worked
-- out by the collector), and whether the pin is only approximate (placed at the area centre).
alter table listings add column if not exists loc_approx boolean not null default false;
alter table listings add column if not exists metro_m integer check (metro_m is null or metro_m >= 0);
alter table listings add column if not exists rail_m integer check (rail_m is null or rail_m >= 0);
alter table listings add column if not exists hospital_m integer check (hospital_m is null or hospital_m >= 0);

create index if not exists listings_metro_m on listings (metro_m) where status = 'active';
create index if not exists listings_rail_m on listings (rail_m) where status = 'active';
create index if not exists listings_hospital_m on listings (hospital_m) where status = 'active';

-- People's own posts are pinned at the area centre and can't set distances themselves
-- (that would let a post claim "300 m from metro"); the app works them out on screen instead.
create or replace function public.guard_nearby() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  -- Same exemptions as guard_listing: the collector (no user), admins and the report trigger.
  if auth.uid() is not null and not public.is_admin()
     and coalesce(current_setting('app.bypass_guard', true), '') <> 'on' then
    new.loc_approx := true;
    new.metro_m := null;
    new.rail_m := null;
    new.hospital_m := null;
  end if;
  return new;
end $$;

drop trigger if exists guard_nearby on listings;
create trigger guard_nearby before insert or update on listings
  for each row execute function public.guard_nearby();
