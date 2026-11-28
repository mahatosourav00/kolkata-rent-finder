"""Square Yards Kolkata rentals, read from schema.org JSON-LD on search pages.

Each listing appears as an `Apartment` (geo, rooms, size, url) and a
`RentAction` (price, dates) sharing the same URL.
"""

from __future__ import annotations

import json
import re
from collections.abc import Iterator

from ..http import Fetcher
from ..models import Listing
from ..normalize import finish, furnishing, kind_from_bedrooms, kind_label, parse_date

SEARCH = "https://www.squareyards.com/rent/property-for-rent-in-kolkata"
_LD = re.compile(r'<script[^>]*application/ld\+json[^>]*>(.*?)</script>', re.S)
_ID = re.compile(r"/(\d+)/?$")


def _details(home: dict) -> dict:
    d: dict = {}
    try:
        baths = int(float(home.get("numberOfBathroomsTotal")))
        if 0 < baths < 20:
            d["bathrooms"] = baths
    except (TypeError, ValueError):
        pass
    floor = home.get("floorlevel", home.get("floorLevel"))
    if isinstance(floor, (int, float)) or (isinstance(floor, str) and floor.strip().isdigit()):
        d["floor"] = "Ground" if int(floor) == 0 else f"Floor {int(floor)}"
    img = home.get("image")
    if isinstance(img, str) and img.startswith("https://img.squareyards.com/"):
        d["photos"] = [img]
    return d


def parse_page(page_html: str) -> list[Listing]:
    homes: dict[str, dict] = {}
    rents: dict[str, dict] = {}
    for block in _LD.findall(page_html):
        try:
            data = json.loads(block)
        except json.JSONDecodeError:
            continue
        for item in data if isinstance(data, list) else [data]:
            if not isinstance(item, dict) or not item.get("url"):
                continue
            t = item.get("@type")
            if t in ("Apartment", "SingleFamilyResidence", "House"):
                homes[item["url"]] = item
            elif t == "RentAction":
                rents[item["url"]] = item
    out: list[Listing] = []
    for url, ra in rents.items():
        home = homes.get(url, {})
        try:
            rent = int(float(ra.get("price")))
        except (TypeError, ValueError):
            continue
        name = (home.get("name") or (ra.get("object") or {}).get("name") or "")
        if re.search(r"office|shop|showroom|warehouse|commercial|plot|land", name, re.I):
            continue
        rooms = home.get("numberOfRooms")
        if rooms is None:
            m = re.search(r"(\d)\s*BHK", name, re.I)
            rooms = m.group(1) if m else None
        kind = kind_from_bedrooms(rooms, name)
        addr = home.get("address") or (ra.get("location") or {}).get("address") or {}
        locality = addr.get("streetAddress") or addr.get("name")
        geo = home.get("geo") or {}
        m = _ID.search(url)
        try:
            size = int(float(home.get("floorSize"))) if home.get("floorSize") else None
        except ValueError:
            size = None
        listing = Listing(
            source="squareyards",
            source_id=m.group(1) if m else url,
            source_url=url,
            kind=kind,
            rent=rent,
            title=f"{kind_label(kind)} for rent in {locality or 'Kolkata'}",
            locality=locality,
            lat=geo.get("latitude"),
            lng=geo.get("longitude"),
            furnishing=furnishing(home.get("description") or ra.get("description")),
            size_sqft=size if size and 50 <= size <= 20000 else None,
            posted_at=parse_date(ra.get("startTime")),
            expires_at=parse_date(ra.get("endTime")),
            details=_details(home),
        )
        out.append(finish(listing))
    return out


_PAGE_LINK = re.compile(r"property-for-rent-in-kolkata\?page=(\d+)")


def last_page(page_html: str) -> int:
    return max((int(n) for n in _PAGE_LINK.findall(page_html)), default=1)


def fetch(fetcher: Fetcher, max_pages: int = 40) -> Iterator[Listing]:
    """Walk to the last page the site links to. A page may hold only offices and shops
    (which we skip), so an empty page is not the end."""
    seen: set[str] = set()
    last = 1
    page = 1
    while page <= min(last if page > 1 else max_pages, max_pages):
        html_ = fetcher.get(SEARCH if page == 1 else f"{SEARCH}?page={page}")
        if page == 1:
            last = min(max(last_page(html_), 1), max_pages)
        for x in parse_page(html_):
            if x.source_id not in seen:
                seen.add(x.source_id)
                yield x
        page += 1
