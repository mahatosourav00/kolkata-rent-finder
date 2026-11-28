"""PropertyWala: residential rentals in Kolkata.

robots.txt allows the search pages and a plain request returns them (probed 2026-11-29).
Each listing is an <article id="P..."> card; coordinates come from the page's map markers.
We keep facts only: the poster's name, phone and description text are never stored
(the description is only read for short terms such as "No brokerage").
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterator

from ..http import Fetcher
from ..models import Listing
from ..normalize import finish, furnishing, kind_from_bedrooms, kind_label, parse_date, poster_kind, terms_from_text

BASE = "https://www.propertywala.com"
SEARCH = BASE + "/properties/type-residential/for-rent/location-kolkata_west_bengal"
MAX_PAGES = 10
_IMG = "https://files.propertywala.com/"

_ARTICLE = re.compile(r'<article id="(P\d+)" class="listing[^"]*">(.*?)</article>', re.S)
_TITLE = re.compile(r'<h3><a href="/P\d+" title="([^"]+)"')
_PRICE = re.compile(r"₹\s*([\d,]+)")
_AREA = re.compile(r'<span class="areaUnit">\s*([\d,.]+)\s*SqFeet', re.I)
_AVAIL = re.compile(r"<label>Availability</label>\s*([^<]+)<")
_POSTED = re.compile(r'<time datetime="(\d{4}-\d{2}-\d{2})"')
_POSTER = re.compile(r'title="Contact [^"(]*\(([^)]+)\)"')
_IMG_SRC = re.compile(r'<img src="(https://files\.propertywala\.com/[^"]+)"')
_DESC = re.compile(r'<div class="">\s*(?:<h4[^>]*>.*?</h4>\s*:)?(.*?)</div>', re.S)
_MARKERS = re.compile(r'"lat":(-?[\d.]+),"lng":(-?[\d.]+)[^{}]*?"link":"/(P\d+)"')
_PAGE = re.compile(r"location-kolkata_west_bengal\?page=(\d+)")
_COMMERCIAL = re.compile(r"office|warehouse|godown|shop|showroom|land|plot|commercial|factory|hotel|space", re.I)


def _rounded(v: float) -> bool:
    return abs(v * 100 - round(v * 100)) < 1e-6


def _int(s: str | None) -> int | None:
    try:
        return int(float(s.replace(",", ""))) if s else None
    except ValueError:
        return None


def parse_page(page_html: str) -> list[Listing]:
    coords = {pid: (float(lat), float(lng)) for lat, lng, pid in _MARKERS.findall(page_html)}
    out: list[Listing] = []
    for pid, body in _ARTICLE.findall(page_html):
        t = _TITLE.search(body)
        if not t:
            continue
        title = html.unescape(t.group(1))  # "2 Bedroom Apartment for rent in Beleghata, Kolkata - P994516292"
        head = title.split(" for rent in ")[0]
        if _COMMERCIAL.search(head):
            continue
        rent = _int((_PRICE.search(body) or [None, None])[1])
        if not rent or rent < 500:
            continue
        m = re.search(r"(\d+)\s*Bedroom", head)
        kind = "rk" if re.search(r"studio|1\s*rk", head, re.I) else kind_from_bedrooms(m.group(1) if m else None, head)
        place = title.split(" for rent in ")[1] if " for rent in " in title else ""
        locality = re.sub(r",\s*Kolkata.*$", "", place).strip() or None
        desc = html.unescape(re.sub(r"<[^>]+>", " ", (_DESC.search(body) or [None, ""])[1]))
        lat, lng = coords.get(pid, (None, None))
        # The site rounds most pins to 0.01 degrees (about 1 km); those aren't real positions,
        # so let the area name place it (marked approximate) instead.
        if lat is not None and (_rounded(lat) or _rounded(lng)):
            lat = lng = None
        details: dict = {}
        if a := _AVAIL.search(body):
            details["available"] = a.group(1).strip()[:40]
        if img := _IMG_SRC.search(body):
            details["photos"] = [img.group(1)]
        if terms := terms_from_text(desc):
            details["terms"] = terms
        size = _int((_AREA.search(body) or [None, None])[1])
        who = (_POSTER.search(body) or [None, None])[1]
        listing = Listing(
            source="propertywala",
            source_id=pid,
            source_url=f"{BASE}/{pid}",
            kind=kind,
            rent=rent,
            title=f"{kind_label(kind)} for rent in {locality or 'Kolkata'}",
            locality=locality,
            lat=lat,
            lng=lng,
            furnishing=furnishing(desc),
            poster_kind=poster_kind(who),
            size_sqft=size if size and 50 <= size <= 20000 else None,
            posted_at=parse_date((_POSTED.search(body) or [None, None])[1]),
            details=details,
        )
        out.append(finish(listing))
    return out


def last_page(page_html: str) -> int:
    return max((int(n) for n in _PAGE.findall(page_html)), default=1)


def fetch(fetcher: Fetcher, max_pages: int = MAX_PAGES) -> Iterator[Listing]:
    seen: set[str] = set()
    last = 1
    page = 1
    while True:
        page_html = fetcher.get(SEARCH if page == 1 else f"{SEARCH}?page={page}")
        if page == 1:
            last = min(last_page(page_html), max_pages)
        for x in parse_page(page_html):
            if x.source_id not in seen:
                seen.add(x.source_id)
                yield x
        page += 1
        if page > last:
            break


