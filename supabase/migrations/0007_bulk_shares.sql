-- Adding many Facebook posts at once. Run after 0001 to 0006.
--
-- Until now every account could have 5 active posts of any kind. Links to posts found elsewhere
-- (Facebook, other sites) now have their own, larger allowance, so one person can bring in a
-- group's worth of posts: 60 active links, and at most 40 added in any hour. A person's own
-- room posts keep the limit of 5.

create or replace function public.guard_listing() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  shared boolean := new.source in ('facebook', 'link');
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
    if shared then
      if (select count(*) from public.listings
          where created_by = auth.uid() and source in ('facebook', 'link')
            and status = 'active' and expires_at > now()) >= 60 then
        raise exception 'You have 60 shared listings showing. Mark some as taken first.';
      end if;
      if (select count(*) from public.listings
          where created_by = auth.uid() and source in ('facebook', 'link')
            and first_seen_at > now() - interval '1 hour') >= 40 then
        raise exception 'You have added 40 listings in the last hour. Try again later.';
      end if;
    elsif (select count(*) from public.listings
           where created_by = auth.uid() and source not in ('facebook', 'link')
             and status = 'active' and expires_at > now()) >= 5 then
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
