"""Magicbricks Kolkata rentals (flats/houses) and PGs.

Rent search pages embed the results as JSON in `window.SERVER_PRELOADED_STATE_`.
A search shows at most 50 pages of 30, so we split Kolkata into
bedroom x budget segments that each fit under that cap.
PG search pages carry their data in `data-*` attributes on each card.
"""

from __future__ import annotations

import html
import json
import re
from collections.abc import Iterator
from urllib.parse import urlencode

from ..http import Fetcher
from ..models import Listing
from ..normalize import (
    finish, furnishing, gender, kind_from_bedrooms, kind_label, parse_date, poster_kind, tenant_pref, terms_from_text,
)

BASE = "https://www.magicbricks.com"
RENT_SEARCH = BASE + "/property-for-rent/residential-real-estate"
PG_SEARCH = BASE + "/pg-in-kolkata-pppfr"

# (bedroom, budget_min, budget_max, max_pages). Budget-heavy segments go deep;
# luxury tails stay shallow to keep each run polite.
SEGMENTS: list[tuple[int, int | None, int | None, int]] = [
    # Measured 2026-11-29: each segment holds 15 to 41 pages, all under the 50-page cap,
    # so together they cover every residential rental Magicbricks lists in Kolkata (about 8,000).
    (1, None, None, 50),
    (2, None, 12000, 50),
    (2, 12000, 18000, 50),
    (2, 18000, 30000, 50),
    (2, 30000, None, 50),
    (3, None, 25000, 50),
    (3, 25000, 45000, 50),
    (3, 45000, None, 50),
    (4, None, None, 50),
    (5, None, None, 10),
]


def rent_url(bedroom: int, bmin: int | None, bmax: int | None, page: int) -> str:
    q: dict[str, str | int] = {"cityName": "Kolkata", "bedroom": bedroom}
    if bmin:
        q["BudgetMin"] = bmin
    if bmax:
        q["BudgetMax"] = bmax
    if page > 1:
        q["page"] = page
    return f"{RENT_SEARCH}?{urlencode(q)}"


def _state(page_html: str) -> dict:
    i = page_html.find("window.SERVER_PRELOADED_STATE_")
    if i < 0:
        raise ValueError("no SERVER_PRELOADED_STATE_ on page (layout changed or blocked)")
    j = page_html.find("=", i) + 1
    return json.JSONDecoder().raw_decode(page_html[j:].lstrip())[0]


def _int(v) -> int | None:
    try:
        return int(float(str(v).replace(",", "")))
    except (TypeError, ValueError):
        return None


_IMG = "https://img.staticmb.com/"
MAX_PHOTOS = 8
MAX_SOCIETY_PHOTOS = 3
_MAINT_PER = [("sq", "sqft_month"), ("quarter", "quarter"), ("year", "year"), ("annual", "year"), ("one", "once"), ("month", "month")]


def _clean(v, limit: int = 60) -> str | None:
    s = str(v).strip() if v not in (None, "") else ""
    return s[:limit] if s and s.lower() not in ("null", "none", "na", "n/a", "0") else None


def details_from(r: dict) -> dict:
    """Facts beyond the basics, from the search result record. No names, phones or copied text."""
    d: dict = {}
    for key, src in (("floor", "floorD"), ("parking", "parkingD"), ("facing", "facingD"), ("flooring", "flooringTyD"),
                     ("age", "acD"), ("power", "powerStatusD"), ("available", "possStatusD"), ("society", "prjname"),
                     ("overlooking", "amenFacingD")):
        if v := _clean(r.get(src)):
            d[key] = v
    if "floor" in d:
        d["floor"] = re.sub(r"\s*Floors?$", "", d["floor"], flags=re.I)
    if v := _clean(r.get("waterStatus")):
        d["water"] = re.sub(r"^Water Availability\s*", "", v)
    for key, src in (("bathrooms", "bathD"), ("balconies", "balconiesD")):
        n = _int(r.get(src))
        if n and 0 < n < 20:
            d[key] = n
    # Carpet area only when it's in square feet and smaller than the built-up size, as it must be.
    carpet, size = _int(r.get("carpetArea")), _int(r.get("caSqFt") or r.get("coveredArea"))
    unit = str(r.get("carpAreaUnit") or "Sq-ft").lower()
    if carpet and unit.startswith("sq-ft") and 50 <= carpet <= (size or 20000):
        d["carpet_sqft"] = carpet
    charge = _int(r.get("maintenanceCharges"))
    if charge and charge > 0:
        per_text = (r.get("maintenanceD") or "monthly").lower()
        d["maintenance"] = charge
        d["maintenance_per"] = next((v for k, v in _MAINT_PER if k in per_text), "month")
    amen = set()
    for m in (r.get("luxAmenMap"), r.get("nonluxAmenMap")):
        if isinstance(m, dict):
            amen.update(str(v).strip() for v in m.values() if v)
    if r.get("luxAmenitiesD"):
        amen.update(x.strip() for x in str(r["luxAmenitiesD"]).split(",") if x.strip())
    if amen:
        d["amenities"] = sorted(a[:40] for a in amen)[:24]
    marks = []
    for item in r.get("landmarkDetails") or []:
        parts = str(item).split("|")
        if len(parts) > 1 and parts[1].strip() and parts[1].strip() not in marks:
            marks.append(parts[1].strip()[:60])
    if marks:
        d["landmarks"] = marks[:6]
    flat, society = [], []
    for u in r.get("allImgPath") or []:
        if not isinstance(u, str) or not u.startswith(_IMG):
            continue
        (society if "/mbimages/project/" in u else flat).append(u)
    if flat:
        d["photos"] = flat[:MAX_PHOTOS]
    if society:
        d["society_photos"] = society[:MAX_SOCIETY_PHOTOS]
    terms = terms_from_text(r.get("dtldesc"))
    if terms:
        d["terms"] = terms
    return d


def parse_rent_page(page_html: str) -> tuple[list[Listing], int]:
    """Returns (listings, page_count)."""
    st = _state(page_html)
    page_count = _int(st.get("searchAdditionalDataBean", {}).get("pageCount")) or 1
    out: list[Listing] = []
    for r in st.get("searchResult") or []:
        if (r.get("transType") or "Rent").lower() != "rent":
            continue
        rent = _int(r.get("price"))
        if not rent or rent < 500:
            continue
        kind = kind_from_bedrooms(r.get("bedroomD"), r.get("propTypeD"))
        locality = r.get("lmtDName") or r.get("locSeoName") or r.get("catAdd1")
        lat, lng = r.get("pmtLat"), r.get("pmtLong")
        if (lat is None or lng is None) and r.get("ltcoordGeo"):
            try:
                lat, lng = (float(x) for x in r["ltcoordGeo"].split(","))
            except ValueError:
                lat = lng = None
        # `url` is the listing page's own path ("2-BHK-...-in-Kolkata&id=4d42..."), served under
        # /propertyDetails/. `seoURL` carries a base64 id whose "+" breaks in browsers; avoid it.
        slug = r.get("url")
        if not slug:
            continue
        prop = r.get("propTypeD") or "Flat"
        title = f"{kind_label(kind)} {prop} for rent in {locality or 'Kolkata'}"
        listing = Listing(
            source="magicbricks",
            source_id=str(r.get("id") or r.get("encId")),
            source_url=f"{BASE}/propertyDetails/{slug.lstrip('/')}",
            kind=kind,
            rent=rent,
            title=title,
            deposit=_int(r.get("bookingAmtExact")),
            locality=locality,
            lat=float(lat) if lat is not None else None,
            lng=float(lng) if lng is not None else None,
            furnishing=furnishing(r.get("furnishedD")),
            tenant_pref=tenant_pref(r.get("tenantsPreference")),
            poster_kind=poster_kind(r.get("userType")),
            size_sqft=_int(r.get("caSqFt") or r.get("coveredArea")),
            posted_at=parse_date(r.get("postDateT")),
            expires_at=parse_date(r.get("endDateT")),
            details=details_from(r),
        )
        if listing.size_sqft is not None and not 50 <= listing.size_sqft <= 20000:
            listing.size_sqft = None
        out.append(finish(listing))
    return out, page_count


_PG_SPAN = re.compile(r'<span id="domcache_pgid_[^"]*"([^>]*)>', re.S)
_ATTR = re.compile(r'data-([a-zA-Z]+)\s*=\s*(?:"([^"]*)"|\'([^\']*)\')')


def parse_pg_page(page_html: str) -> list[Listing]:
    out: list[Listing] = []
    for m in _PG_SPAN.finditer(page_html):
        attrs = {k.lower(): html.unescape(a if a else b) for k, a, b in _ATTR.findall(m.group(1))}
        rent = _int(attrs.get("minprice") or attrs.get("pgrent"))
        if not rent:
            continue
        rent_max = _int(attrs.get("maxprice"))
        locality = attrs.get("pglocality") or None
        sharing = ""
        try:
            avail = json.loads(attrs.get("avail") or "[]")
            sharing = ", ".join(sorted({v.split(",")[0] for d in avail for v in d.values()}))
        except (json.JSONDecodeError, AttributeError):
            pass
        pg_for = attrs.get("pgfor")
        title = f"PG for {pg_for.lower() if pg_for else 'all'} in {locality or 'Kolkata'}"
        if sharing:
            title += f" · {sharing}"
        url_path = attrs.get("pgurl")
        if not url_path:
            continue
        listing = Listing(
            source="magicbricks",
            source_id="pg-" + (attrs.get("pgid") or url_path),
            source_url=f"{BASE}/propertyDetail/{url_path}",
            kind="pg",
            rent=rent,
            rent_max=rent_max if rent_max and rent_max >= rent else None,
            title=title,
            locality=locality,
            gender=gender(pg_for),
            poster_kind="operator" if (attrs.get("usertype") or "").lower() != "owner" else "owner",
        )
        out.append(finish(listing))
    return out


PG_MAX_PAGES = 100  # about 3,000 PGs, 30 a page


def pg_url(page: int) -> str:
    # PG search pages use a path suffix; "?page=2" silently returns page 1 again.
    return PG_SEARCH if page == 1 else f"{PG_SEARCH}/page-{page}"


def fetch(fetcher: Fetcher, max_pages_total: int = 400) -> Iterator[Listing]:
    """About 290 rent pages and up to 100 PG pages: roughly 16 minutes at 2.5 s a page."""
    seen: set[str] = set()
    pages = 0
    for bedroom, bmin, bmax, cap in SEGMENTS:
        page, last = 1, cap
        while page <= min(cap, last) and pages < max_pages_total:
            listings, page_count = parse_rent_page(fetcher.get(rent_url(bedroom, bmin, bmax, page)))
            pages += 1
            last = page_count
            new = [x for x in listings if x.source_id not in seen]
            if not listings:
                break
            for x in new:
                seen.add(x.source_id)
                yield x
            page += 1
    # PGs get their own budget so a long rent run can't crowd them out.
    pg_cap = min(PG_MAX_PAGES, max_pages_total)
    empty = 0
    for page in range(1, pg_cap + 1):
        listings = parse_pg_page(fetcher.get(pg_url(page)))
        new = [x for x in listings if x.source_id not in seen]
        empty = empty + 1 if not new else 0
        if empty >= 2:  # two pages in a row with nothing new: past the end
            break
        for x in new:
            seen.add(x.source_id)
            yield x
