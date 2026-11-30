"""Run the collector.

    python -m krf.run                       # all sources -> Supabase
    python -m krf.run --dry-run --out x.json --source squareyards --max-pages 2
"""

from __future__ import annotations

import argparse
import json
import sys
import traceback
from collections import Counter
from datetime import datetime, timedelta, timezone

from .http import Blocked, Fetcher
from .normalize import sane
from .sources import ADAPTERS, magicbricks, propertywala, squareyards

# Listings first posted longer ago than this are skipped: in Kolkata most rooms go within weeks,
# so an old post is more likely gone than available. Keep in step with MAX_AGE_DAYS in web/src/lib/filters.ts.
MAX_AGE_DAYS = 45


def fresh(x, now: datetime | None = None) -> bool:
    if x.posted_at is None:
        return True  # unknown age: keep; it still drops off 4 days after the source stops showing it
    now = now or datetime.now(timezone.utc)
    posted = x.posted_at if x.posted_at.tzinfo else x.posted_at.replace(tzinfo=timezone.utc)
    return now - posted <= timedelta(days=MAX_AGE_DAYS)


def collect(source: str, fetcher: Fetcher, max_pages: int | None):
    if max_pages is not None:
        if source == "magicbricks":
            return magicbricks.fetch(fetcher, max_pages_total=max_pages)
        if source == "squareyards":
            return squareyards.fetch(fetcher, max_pages=max_pages)
        if source == "propertywala":
            return propertywala.fetch(fetcher, max_pages=max_pages)
    return ADAPTERS[source](fetcher)


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--source", action="append", choices=sorted(ADAPTERS))
    ap.add_argument("--dry-run", action="store_true", help="don't write to Supabase")
    ap.add_argument("--out", help="also write listings to this JSON file")
    ap.add_argument("--max-pages", type=int, help="limit pages per source (for testing)")
    args = ap.parse_args(argv)

    store = None
    if not args.dry_run:
        from .store import SupabaseStore
        store = SupabaseStore()

    # A site blocking GitHub's servers now and then is normal: warn, don't fail the run.
    # Fail only when saving to Supabase broke, or no site gave us anything at all.
    dump, warnings, save_failed, collected = [], [], False, 0
    for source in args.source or list(ADAPTERS):
        fetcher = Fetcher()
        run_id = store.start_run(source) if store else None
        listings, error, too_old = [], None, 0
        try:
            for x in collect(source, fetcher, args.max_pages):
                if not sane(x):
                    continue
                if fresh(x):
                    listings.append(x)
                else:
                    too_old += 1
        except Blocked as e:
            error = f"blocked: {e}"
        except Exception:
            error = traceback.format_exc(limit=3)
        # Keep what we got before a failure; partial data is still fresh data.
        upserted = 0
        if store and listings:
            try:
                upserted = store.upsert(listings)
            except Exception as e:  # noqa: BLE001 - record it and carry on with the next site
                error = f"saving failed: {e}"
                save_failed = True
        ok = error is None and (bool(listings) or source == "telegram")
        if not ok:
            warnings.append(f"{source}: {(error or 'no listings').splitlines()[-1]}")
        collected += len(listings)
        if store:
            store.finish_run(run_id, ok, len(listings), upserted, error)
        kinds = Counter(x.kind for x in listings)
        no_area = sum(1 for x in listings if not x.area_slug)
        print(f"[{source}] requests={fetcher.requests} listings={len(listings)} upserted={upserted} "
              f"no_area={no_area} too_old={too_old} kinds={dict(kinds)} error={error and error.splitlines()[-1]}")
        dump.extend(x.to_row() for x in listings)

    if store:
        # Trends are a nice-to-have: a failure here must not fail the run.
        try:
            print(f"[history] rows={store.record_history()}")
        except Exception as e:  # noqa: BLE001
            print(f"[history] skipped: {e}")
            warnings.append(f"history: {e}")

    if args.out:
        with open(args.out, "w", encoding="utf-8") as f:
            json.dump(dump, f, ensure_ascii=False, indent=1)
    for w in warnings:
        print(f"::warning::{w}")  # shows on the run's summary page in GitHub Actions
    return 1 if save_failed or not collected else 0


if __name__ == "__main__":
    sys.exit(main())
