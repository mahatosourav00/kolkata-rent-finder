"""Turn messy portal fields and free-text posts into our fixed vocabulary."""

from __future__ import annotations

import hashlib
import random
import re
from datetime import datetime, timezone

from . import areas, places
from .models import Listing


def kind_from_bedrooms(bedrooms: int | str | None, prop_type: str | None = None) -> str:
    pt = (prop_type or "").lower()
    if "studio" in pt or re.search(r"\b1\s*rk\b", pt):
        return "rk"
    try:
        n = int(str(bedrooms).strip())
    except (TypeError, ValueError):
        return "house"
    if n <= 0:
        return "rk"
    return {1: "1bhk", 2: "2bhk", 3: "3bhk"}.get(n, "4bhk")


def furnishing(text: str | None) -> str | None:
    t = (text or "").lower()
    if not t:
        return None
    if "semi" in t:
        return "semi"
    if "unfurnish" in t or "non furnish" in t or "non-furnish" in t:
        return "unfurnished"
    if "furnish" in t:
        return "full"
    return None


def tenant_pref(text: str | None) -> str | None:
    t = (text or "").lower()
    if not t:
        return None
    fam, bach = "family" in t, "bachelor" in t
    if fam and bach:
        return "any"
    if fam:
        return "family"
    if bach:
        return "bachelors"
    return None


def gender(text: str | None) -> str | None:
    t = f" {(text or '').lower()} "
    if not t.strip():
        return None
    female = bool(re.search(r"\b(girls?|ladies|lady|female|women|woman)\b", t))
    male = bool(re.search(r"\b(boys?|gents|male|men)\b", t))
    if re.search(r"\bco[- ]?ed|unisex|both\b", t) or (female and male):
        return "any"
    if female:
        return "female"
    if male:
        return "male"
    return None


def poster_kind(text: str | None) -> str | None:
    t = (text or "").lower()
    if "owner" in t:
        return "owner"
    if "agent" in t or "broker" in t or "builder" in t or "dealer" in t:
        return "agent"
    return None


def parse_date(value: str | None) -> datetime | None:
    if not value:
        return None
    v = value.strip().replace("Z", "+00:00")
    try:
        d = datetime.fromisoformat(v)
    except ValueError:
        return None
    return d if d.tzinfo else d.replace(tzinfo=timezone.utc)


# ------------------------------------------------------------------ free text (Telegram / shared posts)

_RENT_RE = re.compile(
    r"(?:rent|rs\.?|inr|₹|price|budget|@)\s*[:\-]?\s*(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|thousand)?"
    r"|(\d{1,3}(?:,\d{3})+|\d+(?:\.\d+)?)\s*(k|thousand)?\s*(?:/-|rs|inr|per month|/month|pm|p\.m\.|monthly|/m\b)"
    r"|\b(\d{1,3}(?:\.\d)?)\s*(k|thousand)\b(?!\s*(?:sq|ft))",
    re.I,
)
_KIND_RE = [
    (re.compile(r"\b1\s*rk\b|\bstudio\b|\bone room kitchen\b|\bsingle room\b", re.I), "rk"),
    (re.compile(r"\bpg\b|paying guest|\bhostel\b|\bmess\b", re.I), "pg"),
    (re.compile(r"flat\s*mate|room\s*mate|sharing|shared|looking for (?:a )?(?:flat|room)mate|replacement", re.I), "shared"),
    (re.compile(r"\b1\s*\.?\s*bhk\b|\bone bhk\b|\b1\s*bed(?:room)?\b", re.I), "1bhk"),
    (re.compile(r"\b2\s*\.?\s*bhk\b|\btwo bhk\b|\b2\s*bed(?:room)?s?\b", re.I), "2bhk"),
    (re.compile(r"\b3\s*\.?\s*bhk\b|\bthree bhk\b|\b3\s*bed(?:room)?s?\b", re.I), "3bhk"),
    (re.compile(r"\b[4-9]\s*\.?\s*bhk\b", re.I), "4bhk"),
]


def _amount(num: str, suffix: str | None) -> int | None:
    try:
        v = float(num.replace(",", ""))
    except ValueError:
        return None
    if suffix:
        v *= 1000
    elif v < 100:  # "rent 12" in a post almost always means 12k
        v *= 1000
    v = int(round(v))
    return v if 1000 <= v <= 500000 else None


def parse_free_text(text: str) -> dict:
    """Best-effort extraction from a social-media rental post.

    Returns keys: kind, rent, area_slug, gender, furnishing, deposit (any may be None).
    """
    out: dict = {"kind": None, "rent": None, "area_slug": None, "gender": None,
                 "furnishing": None, "deposit": None}
    for rx, kind in _KIND_RE:
        if rx.search(text):
            out["kind"] = kind
            break
    deposit_part = re.search(r"(?:deposit|advance|security)[^\n\d]{0,15}(\d[\d,\.]*)\s*(k|thousand)?", text, re.I)
    if deposit_part:
        out["deposit"] = _amount(deposit_part.group(1), deposit_part.group(2))
    for m in _RENT_RE.finditer(text):
        if deposit_part and deposit_part.start() <= m.start() < deposit_part.end():
            continue
        if m.group(1):
            num, suf = m.group(1), m.group(2)
        elif m.group(3):
            num, suf = m.group(3), m.group(4)
        else:
            num, suf = m.group(5), m.group(6)
        amt = _amount(num, suf)
        if amt:
            out["rent"] = amt
            break
    out["area_slug"] = areas.match_text(text)
    out["gender"] = gender(text)
    out["furnishing"] = furnishing(text)
    return out


# ------------------------------------------------------------------ final touches shared by all adapters

_KIND_LABEL = {"rk": "1 RK", "1bhk": "1 BHK", "2bhk": "2 BHK", "3bhk": "3 BHK", "4bhk": "4+ BHK",
               "pg": "PG", "shared": "Shared room", "house": "House"}


def kind_label(kind: str) -> str:
    return _KIND_LABEL[kind]


# Facilities a listing says it has, as short ids the app can filter on (details.has).
# Keep in step with FACILITIES in web/src/lib/facilities.ts.
HAS_RULES: list[tuple[str, re.Pattern]] = [
    ("lift", re.compile(r"\blift\b|elevator", re.I)),
    ("power", re.compile(r"power\s*back\s*-?\s*up|generator|inverter", re.I)),
    ("parking", re.compile(r"^(?!.*visitor).*parking", re.I)),
    ("ac", re.compile(r"air[\s-]?condition|\bac\b", re.I)),
    ("security", re.compile(r"security|cctv|guard", re.I)),
]


def facilities(details: dict) -> list[str]:
    said = [str(s) for s in (details.get("amenities") or []) + (details.get("terms") or [])]
    has = [fid for fid, rx in HAS_RULES if any(rx.search(s) for s in said)]
    parking = details.get("parking")
    if parking and str(parking).strip().lower() != "none" and "parking" not in has:
        has.append("parking")
    return has


# The most a month's rent can sensibly be for each type in and around Kolkata. Anything
# higher is a sale price or a typo (portals mix "₹26 lakh" sale ads into rent results).
# Generous on purpose: Alipore and Ballygunge do have ₹2 lakh flats.
RENT_CAP = {
    "rk": 40_000,
    "1bhk": 100_000,
    "2bhk": 200_000,
    "3bhk": 300_000,
    "4bhk": 800_000,
    "house": 800_000,
    "pg": 50_000,
    "shared": 50_000,
}


def sane(listing: Listing) -> bool:
    """Skip rents that can't be real: below ₹500, or above the cap for the type."""
    return 500 <= listing.rent <= RENT_CAP.get(listing.kind, 5_000_000)


def finish(listing: Listing) -> Listing:
    """Assign an area and make sure the pin sits inside it.

    If the portal's coordinates are far from the matched area (often a city
    centroid), place the pin near the area centre with a stable small offset.
    """
    # Portals send 0,0 (or other junk) when they have no pin. Anything outside the
    # database's box around Kolkata counts as no pin at all.
    if listing.lat is None or listing.lng is None or not (21 <= listing.lat <= 24 and 87 <= listing.lng <= 89.5):
        listing.lat = listing.lng = None
    if listing.rent_max is not None and listing.rent_max <= listing.rent:
        listing.rent_max = None
    listing.area_slug = listing.area_slug or areas.resolve(listing.locality, listing.lat, listing.lng)
    if listing.area_slug:
        c = areas.centre(listing.area_slug)
        if c and (listing.lat is None or areas.km(listing.lat, listing.lng, *c) > 4.0):
            seed = int(hashlib.sha1(f"{listing.source}:{listing.source_id}".encode()).hexdigest()[:8], 16)
            rnd = random.Random(seed)
            listing.lat = c[0] + rnd.uniform(-0.006, 0.006)
            listing.lng = c[1] + rnd.uniform(-0.006, 0.006)
            listing.loc_approx = True
    if has := facilities(listing.details):
        listing.details["has"] = has
    if listing.lat is not None and listing.lng is not None:
        listing.metro_m = places.nearest_m("metro", listing.lat, listing.lng)
        listing.rail_m = places.nearest_m("rail", listing.lat, listing.lng)
        listing.hospital_m = places.nearest_m("hospital", listing.lat, listing.lng)
    return listing


# ------------------------------------------------------------------ terms read from a description
# We never store the poster's text; we only read facts out of it as short labels.
_TERMS: list[tuple[re.Pattern, str | None]] = [
    (re.compile(r"\b(?:no|zero|nil|without)\s+broker(?:age)?\b|\bbroker(?:age)?[\s:-]*(?:free|nil|not\s+applicable|none)\b", re.I), "No brokerage"),
    (re.compile(r"\bbroker(?:age)?\s*(?:fee|charges?)?\s*(?:of|is|:|-|=)?\s*(?:one|1)\s*months?\b", re.I), "Brokerage: one month's rent"),
    (re.compile(r"\bbroker(?:age)?\s*(?:fee|charges?)?\s*(?:of|is|:|-|=)?\s*(?:half|15\s*days)", re.I), "Brokerage: half a month's rent"),
    (re.compile(r"\bmaintenance\s*(?:charges?\s*)?(?:is\s*)?(?:included|inclusive)\b", re.I), "Maintenance included in rent"),
    (re.compile(r"\belectric(?:ity)?\s*(?:bill|charges?)?\s*(?:extra|separate|as\s+per\s+(?:sub[\s-]?)?meter|on\s+actuals?)\b", re.I), "Electricity bill extra"),
    (re.compile(r"\b(?:pets?\s+(?:are\s+)?(?:allowed|welcome|friendly)|pet[\s-]friendly)\b", re.I), "Pets allowed"),
    (re.compile(r"\bno\s+pets?\b|\bpets?\s+not\s+allowed\b", re.I), "No pets"),
    (re.compile(r"\bnon[\s-]?veg(?:etarian)?\s+(?:is\s+)?(?:allowed|ok|permitted)\b", re.I), "Non-veg allowed"),
    (re.compile(r"\b(?:veg(?:etarian)?s?\s+only|only\s+veg(?:etarian)?s?|no\s+non[\s-]?veg)\b", re.I), "Vegetarians only"),
    (re.compile(r"\b(?:24\s*[x/]\s*7|round\s+the\s+clock)\s+(?:security|guard)\b", re.I), "24-hour security"),
    (re.compile(r"\b(?:power|generator|inverter)\s+back[\s-]?up\b", re.I), "Power backup"),
    (re.compile(r"\blift\b|\belevator\b", re.I), "Lift"),
]
_LOCK = re.compile(r"\block[\s-]*in(?:\s+period)?\s*(?:of|is|:|-)?\s*(\d{1,2})\s*months?", re.I)
_NOTICE = re.compile(r"\b(\d{1,2})\s*months?\s*(?:'s\s*)?notice\b", re.I)
_ADVANCE = re.compile(r"\b(\d{1,2})\s*months?\s*(?:'s\s*)?(?:rent\s*)?(?:as\s+)?(?:advance|deposit|security)\b", re.I)
_UNIT = re.compile(r"\belectric(?:ity)?[^.\n]{0,40}?(?:rs\.?|₹|inr)?\s*(\d{1,2}(?:\.\d{1,2})?)\s*(?:/-\s*)?(?:/|per)\s*unit\b", re.I)


def terms_from_text(text: str | None) -> list[str]:
    """Short factual labels found in a listing's description, e.g. "Lock-in 11 months"."""
    if not text:
        return []
    out: list[str] = []
    for pat, label in _TERMS:
        if label and pat.search(text) and label not in out:
            out.append(label)
    if "No brokerage" in out:
        out = [t for t in out if not t.startswith("Brokerage:")]
    if "Vegetarians only" in out and "Non-veg allowed" in out:
        out.remove("Non-veg allowed")
    if m := _LOCK.search(text):
        out.append(f"Lock-in {int(m.group(1))} months")
    if m := _NOTICE.search(text):
        out.append(f"{int(m.group(1))} month{'s' if int(m.group(1)) > 1 else ''} notice")
    if m := _ADVANCE.search(text):
        n = int(m.group(1))
        if 1 <= n <= 12:
            out.append(f"Deposit {n} month{'s' if n > 1 else ''}' rent")
    if m := _UNIT.search(text):
        rate = float(m.group(1))
        if 3 <= rate <= 20:  # plausible ₹/unit; anything else is likely a misread
            out.append(f"Electricity ₹{rate:g} per unit")
            if "Electricity bill extra" in out:
                out.remove("Electricity bill extra")
    return out
