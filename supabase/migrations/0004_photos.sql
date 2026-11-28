-- Photos on people's own posts. Portal listings never get photos here (they link out).
-- Files live in Supabase Storage, bucket `listing-photos`, at <user id>/<listing id>/<file>.
-- The app shrinks each photo on the phone and re-encodes it, which drops hidden location data.
-- Run after 0001 to 0003.

-- ---------------------------------------------------------------- bucket
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('listing-photos', 'listing-photos', true, 1048576, array['image/webp', 'image/jpeg'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

-- Anyone can view (the bucket is public); only the post's owner can add or remove files,
-- and only inside their own folder, for a listing they own that takes photos.
create policy "owners upload photos for their posts" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'listing-photos'
    and (storage.foldername(name))[1] = auth.uid()::text
    and exists (
      select 1 from public.listings l
      where l.id::text = (storage.foldername(name))[2]
        and l.created_by = auth.uid()
        and l.source = 'community'
    )
  );
create policy "owners remove their photos" on storage.objects for delete to authenticated
  using (bucket_id = 'listing-photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- ---------------------------------------------------------------- photo list per listing
create table if not exists public.listing_photos (
  id         uuid primary key default gen_random_uuid(),
  listing_id uuid not null references public.listings (id) on delete cascade,
  path       text not null unique check (char_length(path) <= 200),
  width      integer not null check (width between 50 and 4000),
  height     integer not null check (height between 50 and 4000),
  position   smallint not null default 0 check (position between 0 and 5),
  created_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now()
);
create index if not exists listing_photos_listing_idx on public.listing_photos (listing_id, position);
alter table public.listing_photos enable row level security;

-- Visible whenever the listing itself is visible.
create policy "photos follow their listing" on public.listing_photos for select
  using (exists (select 1 from public.listings l where l.id = listing_id));
create policy "owners add photos" on public.listing_photos for insert to authenticated
  with check (
    created_by = auth.uid()
    and path like auth.uid()::text || '/' || listing_id::text || '/%'
    and exists (select 1 from public.listings l where l.id = listing_id and l.created_by = auth.uid() and l.source = 'community')
  );
create policy "owners reorder photos" on public.listing_photos for update to authenticated
  using (created_by = auth.uid()) with check (created_by = auth.uid());
create policy "owners or admins remove photos" on public.listing_photos for delete to authenticated
  using (created_by = auth.uid() or public.is_admin());

-- At most six photos per listing.
create or replace function public.cap_listing_photos() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if (select count(*) from public.listing_photos where listing_id = new.listing_id) >= 6 then
    raise exception 'A listing can have at most 6 photos' using errcode = 'check_violation';
  end if;
  return new;
end $$;
drop trigger if exists cap_listing_photos on public.listing_photos;
create trigger cap_listing_photos before insert on public.listing_photos
  for each row execute function public.cap_listing_photos();

-- ---------------------------------------------------------------- reporting photos
-- Photos are reported through the listing, with their own reason.
alter table public.reports drop constraint if exists reports_reason_check;
alter table public.reports add constraint reports_reason_check
  check (reason in ('taken', 'fake', 'broker', 'wrong', 'spam', 'photo', 'other'));
