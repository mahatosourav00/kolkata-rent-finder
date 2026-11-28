"""Car travel times (no traffic) from each area to the hubs, via OpenRouteService.

Needs a free key from https://openrouteservice.org (sign up, create a token):

    ORS_API_KEY=... python scripts/area_commutes.py

Writes data/commutes.json as {area_slug: {hub_id: minutes}}. Run it once, and again
only if areas or hubs change. Hubs must match web/src/lib/hubs.ts.
"""

from __future__ import annotations

import json
import os
import sys
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
OUT = ROOT / "data" / "commutes.json"
HUBS = {
    "sector-v": (22.58094, 88.42909),
    "park-street": (22.55516, 88.35012),
    "esplanade": (22.56361, 88.35121),
    "howrah": (22.58287, 88.34281),
    "sealdah": (22.56797, 88.3711),
    "new-town": (22.58, 88.47),
    "airport": (22.652, 88.4463),
}
ENDPOINT = "https://api.openrouteservice.org/v2/matrix/driving-car"
CHUNK = 25  # areas per request, well inside the free plan's matrix limits


def matrix(key: str, areas: list[dict]) -> list[list[float | None]]:
    hubs = list(HUBS.values())
    locations = [[a["lng"], a["lat"]] for a in areas] + [[lng, lat] for lat, lng in hubs]
    body = {
        "locations": locations,
        "sources": list(range(len(areas))),
        "destinations": list(range(len(areas), len(locations))),
        "metrics": ["duration"],
    }
    req = urllib.request.Request(
        ENDPOINT,
        data=json.dumps(body).encode(),
        headers={"Authorization": key, "Content-Type": "application/json", "Accept": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)["durations"]


def main() -> int:
    key = os.environ.get("ORS_API_KEY")
    if not key:
        print("Set ORS_API_KEY (free at openrouteservice.org).", file=sys.stderr)
        return 1
    areas = json.loads((ROOT / "data" / "areas.json").read_text(encoding="utf-8"))
    out: dict[str, dict[str, int]] = {}
    for i in range(0, len(areas), CHUNK):
        chunk = areas[i : i + CHUNK]
        rows = matrix(key, chunk)
        for a, row in zip(chunk, rows):
            out[a["slug"]] = {hub: round(sec / 60) for hub, sec in zip(HUBS, row) if sec is not None}
        time.sleep(2)  # free plan: 40 matrix requests a minute; stay well below
    OUT.write_text(json.dumps(out, indent=1, sort_keys=True), encoding="utf-8")
    print(f"wrote {OUT} for {len(out)} areas")
    return 0


if __name__ == "__main__":
    sys.exit(main())
