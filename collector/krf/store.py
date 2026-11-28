"""Write listings to Supabase through its REST API (PostgREST), stdlib only."""

from __future__ import annotations

import json
import os
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone

from .models import Listing

# A crawled listing stays visible this long after we last saw it at the source.
# Runs happen every 6 hours, so a listing that vanishes from the portal drops
# off within a few days, and one failed run does not empty the map.
KEEP_AFTER_LAST_SEEN = timedelta(days=4)


def unique(listings: list[Listing]) -> list[Listing]:
    """One row per (source, source_id), keeping the last one seen. Portals repeat a listing
    across result pages, and Postgres refuses a batch that upserts the same row twice."""
    return list({(x.source, x.source_id): x for x in listings}.values())


class SupabaseStore:
    def __init__(self, url: str | None = None, service_key: str | None = None):
        self.url = (url or os.environ["SUPABASE_URL"]).rstrip("/")
        self.key = service_key or os.environ["SUPABASE_SERVICE_KEY"]

    def _req(self, method: str, path: str, body=None, prefer: str | None = None):
        headers = {"apikey": self.key, "Content-Type": "application/json"}
        # Legacy service_role keys are JWTs and go in Authorization too. The newer
        # sb_secret_ keys are not JWTs: Supabase reads them from apikey alone.
        if self.key.startswith("eyJ"):
            headers["Authorization"] = f"Bearer {self.key}"
        if prefer:
            headers["Prefer"] = prefer
        data = json.dumps(body).encode() if body is not None else None
        req = urllib.request.Request(f"{self.url}/rest/v1/{path}", data=data, method=method, headers=headers)
        try:
            with urllib.request.urlopen(req, timeout=60) as r:
                raw = r.read()
        except urllib.error.HTTPError as e:
            # Supabase says why in the body (a missing column, a broken rule); keep it.
            raise RuntimeError(f"{method} {path.split('?')[0]}: HTTP {e.code}: {e.read().decode(errors='replace')[:500]}") from None
        return json.loads(raw) if raw else None

    def upsert(self, listings: list[Listing], batch: int = 500) -> int:
        now = datetime.now(timezone.utc)
        rows = []
        for x in unique(listings):
            row = x.to_row()
            keep_until = now + KEEP_AFTER_LAST_SEEN
            if x.expires_at and x.expires_at < keep_until:
                keep_until = x.expires_at
            row["expires_at"] = keep_until.isoformat()
            row["last_seen_at"] = now.isoformat()
            row["status"] = "active"
            rows.append(row)
        for i in range(0, len(rows), batch):
            self._req("POST", "listings?on_conflict=source,source_id", rows[i : i + batch],
                      prefer="resolution=merge-duplicates,return=minimal")
        return len(rows)

    def start_run(self, source: str) -> int:
        res = self._req("POST", "source_runs", {"source": source}, prefer="return=representation")
        return res[0]["id"]

    def finish_run(self, run_id: int, ok: bool, fetched: int, upserted: int, error: str | None) -> None:
        self._req("PATCH", f"source_runs?id=eq.{run_id}", {
            "finished_at": datetime.now(timezone.utc).isoformat(),
            "ok": ok, "fetched": fetched, "upserted": upserted, "error": (error or "")[:1000] or None,
        }, prefer="return=minimal")

    def record_history(self) -> int:
        """Snapshot today's typical rents per area and type (for trends on area pages)."""
        return int(self._req("POST", "rpc/record_rent_history", {}) or 0)
