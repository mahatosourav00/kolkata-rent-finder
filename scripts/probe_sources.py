"""Probe candidate listing sources: is the page allowed by robots.txt, and does a
plain, polite HTTP fetch return real listing content?

No bot-check evasion: one request per URL, honest user-agent, no proxies, no
headless browser. A source that blocks us becomes a deep-link-only source.

Usage: python scripts/probe_sources.py [--out docs/probe.json]
"""

from __future__ import annotations

import argparse
import json
import re
import time
import urllib.error
import urllib.request
import urllib.robotparser
from urllib.parse import urlparse

UA = "KolkataRentFinderBot/0.1 (non-commercial rental search for Kolkata)"

CANDIDATES: dict[str, str] = {
    "olx": "https://www.olx.in/kolkata_g4058980/for-rent-houses-apartments_c1723",
    "nobroker": "https://www.nobroker.in/flats-for-rent-in-kolkata_kolkata",
    "squareyards": "https://www.squareyards.com/rent/property-for-rent-in-kolkata",
    "makaan": "https://www.makaan.com/kolkata-residential-property/rent-property-in-kolkata-city",
    "sulekha": "https://www.sulekha.com/flats-for-rent/kolkata",
    "quikr": "https://www.quikr.com/homes/property-for-rent-in-kolkata",
    "commonfloor": "https://www.commonfloor.com/kolkata-property/for-rent",
    "magicbricks": "https://www.magicbricks.com/property-for-rent/residential-real-estate?cityName=Kolkata",
    "99acres": "https://www.99acres.com/property-for-rent-in-kolkata-ffid",
    "housing": "https://housing.com/in/rent/flats-for-rent-in-kolkata",
    "stanza": "https://www.stanzaliving.com/kolkata",
    "zolo": "https://zolostays.com/pg-in-kolkata",
    "yourspace": "https://www.your-space.in/kolkata",
    "reddit": "https://www.reddit.com/r/kolkata/search.json?q=rent&restrict_sr=1&sort=new&limit=25",
    # Added 2026-11-29 while looking for more listings.
    "squareyards_pg": "https://www.squareyards.com/pg-in-kolkata",
    "realestateindia": "https://www.realestateindia.com/kolkata-property/residential-property-for-rent.htm",
    "propertywala": "https://www.propertywala.com/properties/for-rent/location-kolkata_west_bengal",
    "clickin": "https://kolkata.click.in/real-estate-for-rent-c23",
    "indiaproperty": "https://www.indiaproperty.com/property-for-rent-in-kolkata",
    "quikr_pg": "https://www.quikr.com/homes/pg-in-kolkata",
    "nobroker_pg": "https://www.nobroker.in/pg/kolkata",
    "housing_pg": "https://housing.com/in/rent/pg-in-kolkata",
    "99acres_pg": "https://www.99acres.com/pg-in-kolkata-ffid",
    "proptiger": "https://www.proptiger.com/kolkata/property-for-rent",
    "nestaway": "https://www.nestaway.com/houses-for-rent-in-kolkata",
    "colive": "https://www.colive.com/pg-in-kolkata",
    "flatmates": "https://www.flatmatesindia.com/kolkata",
}

_robots_cache: dict[str, urllib.robotparser.RobotFileParser | None] = {}


def robots_allows(url: str) -> bool | None:
    host = urlparse(url)
    base = f"{host.scheme}://{host.netloc}"
    if base not in _robots_cache:
        rp = urllib.robotparser.RobotFileParser()
        try:
            req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=20) as r:
                rp.parse(r.read().decode("utf-8", "replace").splitlines())
            _robots_cache[base] = rp
        except Exception:
            _robots_cache[base] = None
    rp = _robots_cache[base]
    return None if rp is None else rp.can_fetch(UA, url)


def probe(name: str, url: str) -> dict:
    result: dict = {"source": name, "url": url, "robots_allowed": robots_allows(url)}
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": UA,
            "Accept": "text/html,application/json;q=0.9,*/*;q=0.8",
            "Accept-Language": "en-IN,en;q=0.9",
        },
    )
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            body = r.read().decode("utf-8", "replace")
            result["status"] = r.status
    except urllib.error.HTTPError as e:
        result["status"] = e.code
        body = ""
    except Exception as e:  # network error, TLS, timeout
        result["status"] = None
        result["error"] = f"{type(e).__name__}: {e}"[:200]
        body = ""
    result["bytes"] = len(body)
    title = re.search(r"<title[^>]*>(.*?)</title>", body, re.S | re.I)
    result["title"] = title.group(1).strip()[:120] if title else None
    result["rupee_marks"] = body.count("₹") + len(re.findall(r"\bRs\.?\s?\d", body))
    result["bhk_mentions"] = len(re.findall(r"\b\d\s?(?:BHK|RK)\b", body, re.I))
    result["challenge_page"] = bool(
        re.search(r"captcha|cf-chl|access denied|are you a robot|akamai", body, re.I)
    )
    result["has_next_data"] = "__NEXT_DATA__" in body or "window.__INITIAL_STATE__" in body
    return result


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default="docs/probe.json")
    args = ap.parse_args()
    results = []
    for name, url in CANDIDATES.items():
        r = probe(name, url)
        results.append(r)
        print(
            f"{name:12} status={r['status']} robots={r['robots_allowed']} bytes={r['bytes']:>8} "
            f"rs={r['rupee_marks']:>4} bhk={r['bhk_mentions']:>4} challenge={r['challenge_page']} "
            f"state={r['has_next_data']} | {r.get('title') or r.get('error')}"
        )
        time.sleep(2)
    with open(args.out, "w", encoding="utf-8") as f:
        json.dump(results, f, indent=2, ensure_ascii=False)


if __name__ == "__main__":
    main()
