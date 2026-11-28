"""Map a listing's locality text and/or coordinates to one of our curated areas."""

from __future__ import annotations

import json
import math
import re
from functools import lru_cache
from pathlib import Path

AREAS_FILE = Path(__file__).resolve().parents[2] / "data" / "areas.json"
# Beyond this distance from every area centre a listing is outside our map.
MAX_KM = 6.0


@lru_cache(maxsize=1)
def areas() -> list[dict]:
    return json.loads(AREAS_FILE.read_text(encoding="utf-8"))


def _norm(text: str) -> str:
    return " " + re.sub(r"[^a-z0-9]+", " ", text.lower()).strip() + " "


@lru_cache(maxsize=1)
def _alias_index() -> list[tuple[str, str]]:
    """(normalised alias, slug), longest alias first so 'new alipore' beats 'alipore'."""
    pairs = []
    for a in areas():
        for alias in [a["name"], *a["aliases"]]:
            pairs.append((_norm(alias), a["slug"]))
    pairs.sort(key=lambda p: len(p[0]), reverse=True)
    return pairs


def km(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    h = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(h))


def match_text(text: str | None) -> str | None:
    if not text:
        return None
    t = _norm(text)
    for alias, slug in _alias_index():
        if alias in t:
            return slug
    return None


def nearest(lat: float, lng: float) -> tuple[str, float]:
    best = min(areas(), key=lambda a: km(lat, lng, a["lat"], a["lng"]))
    return best["slug"], km(lat, lng, best["lat"], best["lng"])


def centre(slug: str) -> tuple[float, float] | None:
    for a in areas():
        if a["slug"] == slug:
            return a["lat"], a["lng"]
    return None


def resolve(locality: str | None, lat: float | None, lng: float | None) -> str | None:
    """Text match wins (portals' coordinates are sometimes the city centroid);
    otherwise nearest area within MAX_KM."""
    slug = match_text(locality)
    if slug:
        return slug
    if lat is not None and lng is not None:
        slug, dist = nearest(lat, lng)
        if dist <= MAX_KM:
            return slug
    return None
