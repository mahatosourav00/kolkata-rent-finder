"""Download useful places around Kolkata into data/places.json and data/search_places.json.

Run weekly (see .github/workflows/places.yml). OpenStreetMap comes from the public Overpass
API (three queries, an honest user-agent, a pause between them). Overture Maps places
(built from Meta, Microsoft and Foursquare sources, CDLA-Permissive-2.0) fill gaps: they are
read with the `overturemaps` CLI, which is optional (`--no-overture` skips it).
Data © OpenStreetMap contributors (ODbL) and Overture Maps Foundation.

    python scripts/fetch_places.py                 # writes data/places.json and data/search_places.json
    python scripts/fetch_places.py --check         # prints counts and Overture diagnostics, writes nothing
    python scripts/fetch_places.py --no-overture   # OpenStreetMap only
"""

from __future__ import annotations

import argparse
import gzip
import json
import math
import re
import shutil
import subprocess
import sys
import tempfile
import time
import urllib.error
import urllib.parse
import urllib.request
from datetime import datetime, timezone
from pathlib import Path

OUT = Path(__file__).resolve().parents[1] / "data" / "places.json"
SEARCH_OUT = OUT.with_name("search_places.json")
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


# ---------------------------------------------------------------- Overture

# Lowest Overture confidence kept for the "nearby" list (places.json), and for the search-only list.
# Checked on Kolkata (Dec 2026) with --check: at 0.7 about 13,000 mapped rows pass and a sample looked right;
# the nearby list uses 0.8 only to keep places.json near twice its old size (about 110 KB gzipped).
MIN_CONFIDENCE = 0.8
SEARCH_MIN_CONFIDENCE = 0.7
# In these busy categories the app only shows the closest one, so skip an Overture place when the
# same kind is already within DENSE_GAP metres. Fills gaps without piling up ATMs and schools.
DENSE = {"atm", "pharmacy", "grocery", "clinic", "gym", "school", "park"}
DENSE_GAP = 400

# Overture category (`taxonomy.primary`, or the older `categories.primary`) -> our category. Explicit on purpose: run --check, read the
# "unmapped" list it prints, and add what is worth having.
OVERTURE_CATS = {
    "pharmacy": "pharmacy", "drugstore": "pharmacy",
    "hospital": "hospital", "medical_center": "clinic", "doctor": "clinic", "clinic": "clinic",
    "family_practice": "clinic", "doctors_office": "clinic", "dentist": "clinic", "dental_clinic": "clinic", "outpatient_care_facility": "clinic", "urgent_care_clinic": "clinic",
    "atms": "atm", "atm": "atm", "bank": "atm", "bank_credit_union": "atm", "banks": "atm",
    "bank_or_credit_union": "atm",
    "supermarket": "grocery", "grocery_store": "grocery", "convenience_store": "grocery",
    "fruits_and_vegetables": "grocery", "farmers_market": "market", "public_market": "market",
    "gym": "gym", "sport_or_fitness_facility": "gym", "fitness_trainer": "gym", "gym_and_fitness_center": "gym",
    "park": "park", "playground": "park", "garden": "park",
    "college_university": "college", "university": "college", "college": "college",
    "school": "school", "high_school": "school", "elementary_school": "school", "middle_school": "school",
    "primary_school": "school", "preschool": "school",
    "police_department": "police", "police_station": "police",
    "bus_station": "bus", "bus_stop": "bus",
    "metro_station": "metro", "subway_station": "metro",
    "train_station": "rail", "railway_station": "rail",
}
TRANSPORT = {"bus", "metro", "rail", "ferry"}

# Places people travel to every day but that are not "nearby" amenities: the search-only index.
# The index stores the position in this list.
SEARCH_KINDS = ["Office", "Tech park", "Coworking", "University", "College", "Hospital", "Mall", "Government office"]
SK = {k: i for i, k in enumerate(SEARCH_KINDS)}
OVERTURE_SEARCH = {
    "corporate_office": "Office", "corporate_or_business_office": "Office", "business_to_business": "Office", "professional_services": "Office",
    "information_technology_company": "Office", "software_development": "Office", "professional_service": "Office",
    "it_service_and_computer_repair": "Office", "computer_hardware_company": "Office", "technology_company": "Office",
    "coworking_space": "Coworking", "shared_office_space": "Coworking",
    "university": "University", "college_university": "University", "college": "College",
    "hospital": "Hospital", "medical_center": "Hospital",
    "shopping_center": "Mall", "shopping_mall": "Mall",
    "government_office": "Government office", "public_service_and_government": "Government office",
    "local_and_state_government_offices": "Government office",
}


def overture_category(primary: str | None) -> str | None:
    return OVERTURE_CATS.get((primary or "").strip().lower())


def overture_search_kind(primary: str | None) -> str | None:
    return OVERTURE_SEARCH.get((primary or "").strip().lower())


def metres(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    x = math.radians(lng2 - lng1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return 6_371_000 * math.hypot(x, y)


def name_tokens(name: str) -> set[str]:
    return set(re.sub(r"[^a-z0-9]+", " ", name.lower()).split())


def similar_names(a: str, b: str) -> bool:
    """Token overlap of at least half of the shorter name."""
    ta, tb = name_tokens(a), name_tokens(b)
    if not ta or not tb:
        return False
    return len(ta & tb) / min(len(ta), len(tb)) >= 0.5


class Grid:
    """Tiny spatial index (about 1 km cells) for 'is there one of these already nearby?'."""

    CELL = 0.01

    def __init__(self) -> None:
        self.cells: dict[tuple[int, int, str], list[tuple[float, float, str]]] = {}

    def _key(self, lat: float, lng: float) -> tuple[int, int]:
        return math.floor(lat / self.CELL), math.floor(lng / self.CELL)

    def add(self, group: str, lat: float, lng: float, name: str = "") -> None:
        a, b = self._key(lat, lng)
        self.cells.setdefault((a, b, group), []).append((lat, lng, name))

    def near(self, group: str, lat: float, lng: float, within: float):
        a, b = self._key(lat, lng)
        for da in (-1, 0, 1):
            for db in (-1, 0, 1):
                for plat, plng, pname in self.cells.get((a + da, b + db, group), []):
                    d = metres(lat, lng, plat, plng)
                    if d <= within:
                        yield d, pname


def is_duplicate(grid: Grid, cat: str, lat: float, lng: float, name: str) -> bool:
    """OSM wins: drop an Overture place if OSM has the same kind within 60 m, or within 150 m
    with a similar name. Transport stops: anything within 150 m counts as the same stop."""
    if cat in TRANSPORT:
        return any(True for _ in grid.near(cat, lat, lng, 150))
    if cat in DENSE and any(True for _ in grid.near(cat, lat, lng, DENSE_GAP)):
        return True
    for d, other in grid.near(cat, lat, lng, 150):
        if d <= 60 or similar_names(name, other):
            return True
    return False


def parse_overture(path: Path) -> list[dict]:
    rows = []
    with path.open(encoding="utf-8") as fh:
        for line in fh:
            line = line.strip().lstrip(chr(0x1E))
            if not line:
                continue
            try:
                f = json.loads(line)
                lng, lat = f["geometry"]["coordinates"][:2]
                pr = f.get("properties", {})
                if pr.get("operating_status") in ("closed", "permanently_closed"):
                    continue
                rows.append({
                    "lat": round(lat, 5), "lng": round(lng, 5),
                    "name": ((pr.get("names") or {}).get("primary") or "").strip()[:60],
                    "primary": (pr.get("taxonomy") or {}).get("primary") or (pr.get("categories") or {}).get("primary"),
                    "conf": float(pr.get("confidence") or 0),
                })
            except (ValueError, KeyError, TypeError):
                continue
    return rows


def overture_rows(bbox: tuple[float, float, float, float], reuse: Path | None = None) -> list[dict]:
    """Download Overture places for the box with the official CLI. [] (with a warning) if it is not installed."""
    if reuse is not None:
        return parse_overture(reuse)
    exe = shutil.which("overturemaps") or shutil.which("overturemaps", path=str(Path(sys.executable).parent))
    if not exe:
        print("warning: the `overturemaps` CLI is not installed; skipping Overture (pip install overturemaps)", file=sys.stderr)
        return []
    s, w, n, e = bbox
    with tempfile.TemporaryDirectory() as tmp:
        out = Path(tmp) / "places.geojsonseq"
        cmd = [exe, "download", f"--bbox={w},{s},{e},{n}", "-f", "geojsonseq", "--type=place", "-o", str(out)]
        try:
            subprocess.run(cmd, check=True, timeout=1800)
        except (subprocess.SubprocessError, OSError) as exc:
            print(f"warning: Overture download failed ({exc}); skipping Overture", file=sys.stderr)
            return []
        return parse_overture(out)


def merge_overture(places: list[list], rows: list[dict], min_conf: float = MIN_CONFIDENCE) -> tuple[list[list], int]:
    """Add Overture places (confident, mapped to our categories, not already in OSM)."""
    grid = Grid()
    for ci, lat, lng, name in places:
        grid.add(CATS[ci][0], lat, lng, name)
    added = []
    for r in sorted(rows, key=lambda r: -r["conf"]):
        cat = overture_category(r["primary"])
        if cat is None or r["conf"] < min_conf:
            continue
        if cat in ("park", "gym", "school") and not r["name"]:
            continue
        if is_duplicate(grid, cat, r["lat"], r["lng"], r["name"]):
            continue
        grid.add(cat, r["lat"], r["lng"], r["name"])
        added.append([IDX[cat], r["lat"], r["lng"], r["name"]])
    merged = places + added
    merged.sort(key=lambda p: (p[0], p[1], p[2]))
    return merged, len(added)


def search_query() -> str:
    b = ",".join(str(x) for x in BBOX)
    parts = [
        'nwr["name"]["office"~"^(company|government|it|coworking|educational_institution)$"]',
        'nwr["name"]["amenity"="coworking_space"]',
        'nwr["name"]["shop"="mall"]',
        'nwr["name"]["building"="office"]',
    ]
    return "[out:json][timeout:180];(" + "".join(f"{p}({b});" for p in parts) + ");out center tags;"


def osm_search_kind(t: dict) -> str | None:
    nm = name_of(t)
    if not nm:
        return None
    if t.get("amenity") == "coworking_space" or t.get("office") == "coworking":
        return "Coworking"
    if t.get("shop") == "mall":
        return "Mall"
    if t.get("office") == "government":
        return "Government office"
    if t.get("office") == "educational_institution":
        return "College"
    if re.search(r"tech(nology)? park|it park|infocity|info park|campus|\bsez\b", nm, re.I):
        return "Tech park"
    if t.get("office") or t.get("building") == "office" or t.get("landuse") == "commercial":
        return "Office"
    return None


def build_search(osm_search_raw: dict, places: list[list], overture: list[dict], min_conf: float = SEARCH_MIN_CONFIDENCE) -> list[list]:
    """[[lat, lng, name, kindIndex], ...] best first: named places people commute to, for the 'my place' search only."""
    out: list[tuple[float, list]] = []  # (confidence, row); OSM counts as 1.0
    grid = Grid()

    def add(conf: float, lat: float, lng: float, name: str, kind: str) -> None:
        if any(similar_names(name, other) for _, other in grid.near("s", lat, lng, 150)):
            return
        grid.add("s", lat, lng, name)
        out.append((conf, [round(lat, 5), round(lng, 5), name, SK[kind]]))

    for e in osm_search_raw["elements"]:
        t = e.get("tags", {})
        kind = osm_search_kind(t)
        lat = e.get("lat", e.get("center", {}).get("lat"))
        lng = e.get("lon", e.get("center", {}).get("lon"))
        if kind and lat is not None and lng is not None:
            add(1.0, lat, lng, name_of(t), kind)
    # Named colleges and hospitals already held for "nearby".
    for ci, lat, lng, name in places:
        cat = CATS[ci][0]
        if name and cat in ("college", "hospital"):
            add(0.95, lat, lng, name, "College" if cat == "college" else "Hospital")
    for r in sorted(overture, key=lambda r: -r["conf"]):
        kind = overture_search_kind(r["primary"])
        if kind and r["name"] and r["conf"] >= min_conf:
            add(r["conf"], r["lat"], r["lng"], r["name"], kind)
    out.sort(key=lambda x: -x[0])
    return [row for _, row in out]


def trim_to_budget(rows: list[list], wrap, limit_bytes: int = 400_000) -> list[list]:
    """Keep the file under about 400 KB gzipped, dropping the tail (lowest confidence) first."""
    while rows:
        size = len(gzip.compress(json.dumps(wrap(rows), ensure_ascii=False, separators=(",", ":")).encode()))
        if size <= limit_bytes:
            break
        rows = rows[: int(len(rows) * 0.9)]
    return rows


def overture_report(rows: list[dict]) -> None:
    """--check output: counts per cut-off, and the commonest categories we do not map yet."""
    kept = {t: sum(1 for r in rows if r["conf"] >= t and overture_category(r["primary"])) for t in (0.5, 0.6, 0.7, 0.8)}
    print("overture rows:", len(rows), "| mapped rows kept at confidence >=", kept)
    unmapped: dict[str, int] = {}
    for r in rows:
        k = r["primary"] or "(none)"
        if r["conf"] >= SEARCH_MIN_CONFIDENCE and not overture_category(r["primary"]) and not overture_search_kind(r["primary"]):
            unmapped[k] = unmapped.get(k, 0) + 1
    print("top unmapped categories:", sorted(unmapped.items(), key=lambda kv: -kv[1])[:50])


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
    ap.add_argument("--check", action="store_true", help="print counts and Overture diagnostics, write nothing")
    ap.add_argument("--overture-file", type=Path, help="reuse a file saved by `overturemaps download -f geojsonseq` (for tuning)")
    ap.add_argument("--no-overture", action="store_true", help="OpenStreetMap only")
    args = ap.parse_args()
    places = build_places(overpass(places_query()))
    time.sleep(10)
    lines = build_lines(overpass(lines_query()))
    time.sleep(10)
    try:
        search_raw = overpass(search_query())
    except urllib.error.URLError as exc:  # the search index is a bonus: carry on without the extra OSM offices
        print(f"warning: office query failed ({exc}); search index will use Overture and named colleges only", file=sys.stderr)
        search_raw = {"elements": []}
    osm_counts = {c: sum(1 for p in places if p[0] == i) for i, (c, _) in enumerate(CATS)}
    print("OSM:", json.dumps(osm_counts), f"metro lines={len(lines)}")
    if sum(osm_counts.values()) < 1000:
        print("too few places; Overpass may have returned a partial result. Not writing.", file=sys.stderr)
        return 1
    overture = [] if args.no_overture else overture_rows(BBOX, args.overture_file)
    if overture:
        overture_report(overture)
    places, added = merge_overture(places, overture)
    search = build_search(search_raw, places, overture)
    counts = {c: sum(1 for p in places if p[0] == i) for i, (c, _) in enumerate(CATS)}
    print("all:", json.dumps(counts), f"(Overture added {added})", f"search places={len(search)}")
    if args.check:
        return 0
    source = "© OpenStreetMap contributors, ODbL" + ("; © Overture Maps Foundation" if overture else "")
    updated = datetime.now(timezone.utc).strftime("%Y-%m-%d")
    doc = {
        "updated": updated,
        "source": source,
        "categories": [{"id": c, "label": label} for c, label in CATS],
        "places": places,
        "metro_lines": lines,
    }
    OUT.write_text(json.dumps(doc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {OUT} ({OUT.stat().st_size // 1024} KB, {len(gzip.compress(OUT.read_bytes())) // 1024} KB gzipped)")

    def wrap(rows: list[list]) -> dict:
        return {"updated": updated, "source": source, "kinds": SEARCH_KINDS, "places": rows}

    search = trim_to_budget(search, wrap)
    SEARCH_OUT.write_text(json.dumps(wrap(search), ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"wrote {SEARCH_OUT} ({SEARCH_OUT.stat().st_size // 1024} KB, {len(gzip.compress(SEARCH_OUT.read_bytes())) // 1024} KB gzipped)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
