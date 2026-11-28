"""Nearest useful places (from data/places.json, OpenStreetMap) for a listing's pin."""

from __future__ import annotations

import json
import math
from functools import lru_cache
from pathlib import Path

PLACES_FILE = Path(__file__).resolve().parents[2] / "data" / "places.json"
CELL = 0.02  # degrees, about 2 km: a place within 2 km is in this cell or a neighbour


@lru_cache(maxsize=1)
def _index() -> tuple[dict[str, int], dict[tuple[int, int, int], list[tuple[float, float]]]]:
    if not PLACES_FILE.exists():
        return {}, {}
    doc = json.loads(PLACES_FILE.read_text(encoding="utf-8"))
    cats = {c["id"]: i for i, c in enumerate(doc["categories"])}
    grid: dict[tuple[int, int, int], list[tuple[float, float]]] = {}
    for cat, lat, lng, _name in doc["places"]:
        grid.setdefault((cat, int(lat // CELL), int(lng // CELL)), []).append((lat, lng))
    return cats, grid


def metres(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Equirectangular distance; exact enough within a few km."""
    x = math.radians(lng2 - lng1) * math.cos(math.radians((lat1 + lat2) / 2))
    y = math.radians(lat2 - lat1)
    return 6_371_000 * math.hypot(x, y)


def nearest_m(cat: str, lat: float, lng: float) -> int | None:
    """Metres to the nearest place of this category within about 2 km, else None."""
    cats, grid = _index()
    if cat not in cats:
        return None
    ci, gy, gx = cats[cat], int(lat // CELL), int(lng // CELL)
    best = None
    for dy in (-1, 0, 1):
        for dx in (-1, 0, 1):
            for plat, plng in grid.get((ci, gy + dy, gx + dx), ()):
                d = metres(lat, lng, plat, plng)
                if best is None or d < best:
                    best = d
    return round(best) if best is not None and best <= 2000 else None
