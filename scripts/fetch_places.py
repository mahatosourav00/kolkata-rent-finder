"""Download useful places around Kolkata from OpenStreetMap into data/places.json.

Run weekly (see .github/workflows/places.yml). Uses the public Overpass API with two
queries, an honest user-agent and a pause between them. Data © OpenStreetMap
contributors, ODbL: the app credits OpenStreetMap on the map.

    python scripts/fetch_places.py            # writes data/places.json
    python scripts/fetch_places.py --check    # prints counts only
"""

from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "data" / "places.json"
ENDPOINT = "https://overpass-api.de/api/interpreter"
UA = "KolkataRentFinderBot/0.1 (non-commercial rental search for Kolkata)"
# South, west, north, east: Kolkata, Howrah, Hooghly riverside towns, Barasat, Sonarpur.
BBOX = (22.30, 88.10, 22.98, 88.65)

# Order matters: it is the index stored with each place, and the order the app shows them in.
CATS = [
    ("metro", "Metro station"),
    ("rail", "Railway station"),
    ("bus", "Bus stop"),
    ("ferry", "Ferry ghat"),
    ("market", "Market"),
    ("grocery", "Grocery or supermarket"),
    ("atm", "ATM or bank"),
    ("pharmacy", "Pharmacy"),
    ("hospital", "Hospital"),
    ("clinic", "Clinic"),
    ("police", "Police station"),
    ("school", "School"),
    ("college", "College"),
    ("park", "Park"),
    ("gym", "Gym"),
]
IDX = {c: i for i, (c, _) in enumerate(CATS)}


def overpass(query: str, tries: int = 4) -> dict:
    """Overpass is a shared free service: on 429/5xx wait and try again, a few times only."""
    data = urllib.parse.urlencode({"data": query}).encode()
    for attempt in range(tries):
        req = urllib.request.Request(ENDPOINT, data=data, headers={"User-Agent": UA})
        try:
            with urllib.request.urlopen(req, timeout=240) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            if e.code not in (429, 502, 503, 504) or attempt == tries - 1:
                raise
            time.sleep(30 * (attempt + 1))
    raise RuntimeError("unreachable")


def places_query() -> str:
    b = ",".join(str(x) for x in BBOX)
    parts = [
        'nwr["railway"~"^(station|halt)$"]',
        'nwr["public_transport"="station"]["subway"="yes"]',
        'nwr["highway"="bus_stop"]',
        'nwr["amenity"~"^(ferry_terminal|marketplace|atm|bank|pharmacy|hospital|clinic|doctors|police|school|college|university)$"]',
        'nwr["shop"~"^(supermarket|convenience|greengrocer)$"]',
        'nwr["leisure"~"^(park|fitness_centre)$"]',
    ]
    body = "".join(f"{p}({b});" for p in parts)
    return f"[out:json][timeout:180];({body});out center tags;"


def lines_query() -> str:
    b = ",".join(str(x) for x in BBOX)
    return f'[out:json][timeout:180];relation["route"="subway"]({b});out geom;'


def category(t: dict) -> str | None:
    rail = t.get("railway")
    if rail in ("station", "halt") or t.get("public_transport") == "station":
        # "subway=yes" alone also marks pedestrian underpasses, so it needs a metro network too.
        metro = t.get("station") in ("subway", "light_rail") or "metro" in (t.get("network", "") + t.get("operator", "")).lower()
        nm = name_of(t).lower()
        if nm.startswith("subway to"):  # a pedestrian underpass tagged like a station
            return None
        if metro and "railway station" not in nm:
            return "metro"
        if rail in ("station", "halt") and (t.get("station") not in ("monorail", "funicular", "subway") or "railway station" in nm) and t.get("usage") != "industrial":
            return "rail"
        return None
    if t.get("highway") == "bus_stop":
        return "bus"
    a = t.get("amenity")
    if a == "ferry_terminal":
        return "ferry"
    if a == "marketplace":
        return "market"
    if a in ("atm", "bank"):
        return "atm"
    if a == "pharmacy":
        return "pharmacy"
    if a == "hospital":
        return "hospital"
    if a in ("clinic", "doctors"):
        return "clinic"
    if a == "police":
        return "police"
    if a == "school":
        return "school"
    if a in ("college", "university"):
        return "college"
    if t.get("shop") in ("supermarket", "convenience", "greengrocer"):
        return "grocery"
    if t.get("leisure") == "park":
        return "park"
    if t.get("leisure") == "fitness_centre":
        return "gym"
    return None


def name_of(t: dict) -> str:
    return (t.get("name:en") or t.get("name") or "").strip()[:60]


def build_places(raw: dict) -> list[list]:
    out: dict[tuple, list] = {}
    for e in raw["elements"]:
        t = e.get("tags", {})
        cat = category(t)
        if cat is None:
            continue
        lat = e.get("lat", e.get("center", {}).get("lat"))
        lng = e.get("lon", e.get("center", {}).get("lon"))
        if lat is None or lng is None:
            continue
        name = name_of(t)
        # Small unnamed parks and private gyms say little; skip them.
        if cat in ("park", "gym", "school") and not name:
            continue
        lat, lng = round(lat, 5), round(lng, 5)
        # A station is often mapped twice (node and building); keep one per name per category.
        key = (cat, name.lower()) if name and cat in ("metro", "rail", "hospital", "market", "college") else (cat, lat, lng)
        if key in out and name:
            continue
        out[key] = [IDX[cat], lat, lng, name]
    return sorted(out.values(), key=lambda p: (p[0], p[1], p[2]))


def build_lines(raw: dict) -> list[dict]:
    lines = []
    for r in raw["elements"]:
        t = r.get("tags", {})
        segs = []
        for m in r.get("members", []):
            if m.get("type") == "way" and m.get("geometry") and m.get("role", "") in ("", "forward", "backward"):
                segs.append([[round(p["lon"], 5), round(p["lat"], 5)] for p in m["geometry"]])
        if not segs:
            continue
        full = t.get("name:en") or t.get("name") or t.get("ref") or "Metro"
        lines.append({"name": full.split("(")[0].strip()[:40], "colour": t.get("colour", "#888888"), "segments": segs})
    # Each line is usually mapped once per direction; keep one per colour+name.
    seen, unique = set(), []
    for line in sorted(lines, key=lambda x: -sum(len(s) for s in x["segments"])):
        k = (line["colour"].lower(), line["name"].lower())
        if k not in seen:
            seen.add(k)
            unique.append(line)
    return unique


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true", help="print counts, write nothing")
    args = ap.parse_args()
    places = build_places(overpass(places_query()))
    time.sleep(10)
    lines = build_lines(overpass(lines_query()))
    counts = {c: sum(1 for p in places if p[0] == i) for i, (c, _) in enumerate(CATS)}
    print(json.dumps(counts), f"metro lines={len(lines)}")
    if sum(counts.values()) < 1000:
        print("too few places; Overpass may have returned a partial result. Not writing.", file=sys.stderr)
        return 1
    if args.check:
        return 0
    doc = {
        "updated": datetime.now(timezone.utc).strftime("%Y-%m-%d"),
        "source": "© OpenStreetMap contributors, ODbL",
        "categories": [{"id": c, "label": label} for c, label in CATS],
        "places": places,
        "metro_lines": lines,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
