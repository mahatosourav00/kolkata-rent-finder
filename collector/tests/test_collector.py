import json
from pathlib import Path

import pytest

from krf import areas
from krf.models import Listing
from krf.normalize import kind_from_bedrooms, parse_free_text
from krf.sources import magicbricks, squareyards, telegram

FIX = Path(__file__).parent / "fixtures"


def read(name: str) -> str:
    return (FIX / name).read_text(encoding="utf-8")


# ---------------------------------------------------------------- areas

@pytest.mark.parametrize("text,slug", [
    ("2 BHK near Sec V, Kolkata", "sector-v"),
    ("Flat in New Alipore block G", "new-alipore"),
    ("Alipore Road", "alipore"),
    ("Action Area 3, Newtown", "new-town"),
    ("Behala Chowrasta", "behala"),
    ("near Jadavpur 8B bus stand", "jadavpur"),
    ("Kestopur, VIP road", "baguiati"),
    ("Siliguri", None),
])
def test_match_text(text, slug):
    assert areas.match_text(text) == slug


def test_areas_have_unique_slugs_and_sane_coordinates():
    slugs = [a["slug"] for a in areas.areas()]
    assert len(slugs) == len(set(slugs))
    for a in areas.areas():
        assert 22.2 < a["lat"] < 23.1 and 87.9 < a["lng"] < 88.7, a["slug"]


def test_resolve_by_coordinates_when_no_text():
    assert areas.resolve(None, 22.5735, 88.4331) == "sector-v"
    assert areas.resolve(None, 26.7, 88.4) is None  # Siliguri: outside the map


# ---------------------------------------------------------------- free text

@pytest.mark.parametrize("text,kind,rent,area", [
    ("1 RK near Sec V 6k only, girls preferred", "rk", 6000, "sector-v"),
    ("2bhk behala 12000 per month, deposit 24000", "2bhk", 12000, "behala"),
    ("Looking for a flatmate in Salt Lake. Rent Rs 7,500", "shared", 7500, "salt-lake"),
    ("Boys PG in Garia with food @ 5500/-", "pg", 5500, "garia"),
    ("3 BHK semi furnished Rajarhat rent 25k", "3bhk", 25000, "rajarhat"),
])
def test_parse_free_text(text, kind, rent, area):
    p = parse_free_text(text)
    assert (p["kind"], p["rent"], p["area_slug"]) == (kind, rent, area)


def test_free_text_deposit_not_mistaken_for_rent():
    p = parse_free_text("1BHK Kasba. Advance 30000. Rent 9000")
    assert p["rent"] == 9000 and p["deposit"] == 30000


def test_kind_from_bedrooms():
    assert kind_from_bedrooms("2", "Multistorey Apartment") == "2bhk"
    assert kind_from_bedrooms("1", "Studio Apartment") == "rk"
    assert kind_from_bedrooms("6", None) == "4bhk"
    assert kind_from_bedrooms(None, None) == "house"


# ---------------------------------------------------------------- adapters

def test_magicbricks_rent_page():
    listings, pages = magicbricks.parse_rent_page(read("magicbricks_rent.html"))
    assert pages == 50
    assert len(listings) == 6
    first = listings[0]
    assert first.kind == "2bhk" and first.rent == 81000
    assert first.area_slug == "mukundapur"
    assert first.source_url == (
        "https://www.magicbricks.com/propertyDetails/"
        "2-BHK-2200-Sq-ft-Multistorey-Apartment-FOR-Rent-Mukundapur-in-Kolkata&id=4d423835353630363339"
    )
    assert "+" not in first.source_url
    assert first.furnishing == "semi" and first.poster_kind == "agent"
    row = first.to_row()
    # facts only: nothing personal leaks into the stored row
    assert not {"oname", "contName", "notes"} & set(row)
    for x in listings:
        assert x.rent >= 500 and x.title


def test_magicbricks_pg_page():
    listings = magicbricks.parse_pg_page(read("magicbricks_pg.html"))
    assert listings
    pg = listings[0]
    assert pg.kind == "pg" and pg.rent == 7000 and pg.rent_max == 8000
    assert pg.gender == "male" and pg.area_slug == "new-town"
    assert "Twin Sharing" in pg.title


def test_squareyards_page():
    listings = squareyards.parse_page(read("squareyards_rent.html"))
    assert listings
    kasba = next(x for x in listings if x.locality == "Kasba")
    assert kasba.kind == "2bhk" and kasba.rent == 25000 and kasba.area_slug == "kasba"
    assert kasba.source_url.startswith("https://www.squareyards.com/")


def test_telegram_parser():
    page = (
        '<div data-post="kolrent/42"><div class="tgme_widget_message_text js-message_text">'
        "1BHK available in Dum Dum Park<br/>Rent 9500 per month</div>"
        '<time datetime="2026-11-20T10:00:00+00:00"></time></div>'
        '<div data-post="kolrent/43"><div class="tgme_widget_message_text">Good morning all</div>'
        '<time datetime="2026-11-20T11:00:00+00:00"></time></div>'
    )
    listings = telegram.parse_channel_page(page)
    assert len(listings) == 1
    x = listings[0]
    assert (x.kind, x.rent, x.area_slug, x.source_url) == ("1bhk", 9500, "dum-dum", "https://t.me/kolrent/42")


def test_nearest_metro_distance():
    from krf import places

    # About 330 m north of Park Street metro station.
    d = places.nearest_m("metro", 22.5581, 88.3501)
    assert d is not None and 250 < d < 450
    # Far out in the Sundarbans fringe: nothing within 2 km.
    assert places.nearest_m("metro", 22.31, 88.62) is None


def test_finish_marks_repinned_listings_approximate_and_adds_distances():
    from krf.models import Listing
    from krf.normalize import finish

    pinned = finish(Listing("magicbricks", "1", "https://x", "1bhk", 9000, "t", locality="Park Street", lat=22.5530, lng=88.3510))
    assert pinned.loc_approx is False and pinned.metro_m is not None and pinned.metro_m < 600
    centred = finish(Listing("telegram", "2", "https://x", "1bhk", 9000, "t", locality="Behala"))
    assert centred.loc_approx is True and centred.area_slug == "behala"
    row = centred.to_row()
    assert {"loc_approx", "metro_m", "rail_m", "hospital_m"} <= row.keys()


@pytest.mark.parametrize(
    "text,expected",
    [
        ("Zero brokerage, direct from owner. Lock in period 11 months.", ["No brokerage", "Lock-in 11 months"]),
        ("Brokerage one month. 2 months advance. Electricity Rs 8 per unit.", ["Brokerage: one month's rent", "Deposit 2 months' rent", "Electricity ₹8 per unit"]),
        ("Only veg. No pets. Maintenance included. 1 month notice", ["Maintenance included in rent", "No pets", "Vegetarians only", "1 month notice"]),
        ("Electricity bill extra as per sub meter, power back up, lift", ["Electricity bill extra", "Power backup", "Lift"]),
        ("Nice flat near metro", []),
    ],
)
def test_terms_from_text(text, expected):
    from krf.normalize import terms_from_text

    assert terms_from_text(text) == expected


def test_magicbricks_details_and_photos():
    listings, _ = magicbricks.parse_rent_page((FIX / "magicbricks_rent.html").read_text(encoding="utf-8"))
    d = listings[0].details
    assert d["floor"] == "11 of 24"
    assert d["bathrooms"] == 2 and d["maintenance"] == 8000 and d["maintenance_per"] == "month"
    assert "Service/Goods Lift" in d["amenities"]
    assert all(u.startswith("https://img.staticmb.com/") for u in d["photos"])
    assert len(d["photos"]) <= magicbricks.MAX_PHOTOS
    # Facts only: no names, phones or the poster's text.
    blob = json.dumps(d)
    assert "Banerjee" not in blob and "Beautiful" not in blob


def test_propertywala_page():
    from krf.sources import propertywala

    page = (FIX / "propertywala_rent.html").read_text(encoding="utf-8")
    listings = propertywala.parse_page(page)
    assert len(listings) >= 20
    assert propertywala.last_page(page) >= 2
    first = next(x for x in listings if x.source_id == "P588429489")
    assert (first.kind, first.rent, first.size_sqft, first.poster_kind) == ("1bhk", 8300, 411, "agent")
    assert first.area_slug == "salt-lake" and first.posted_at is not None
    assert first.details["photos"][0].startswith("https://files.propertywala.com/")
    # Rounded pins are replaced by an approximate pin in the named area.
    assert first.loc_approx is True
    # No offices or warehouses, and no personal data.
    assert all(x.kind in ("rk", "1bhk", "2bhk", "3bhk", "4bhk", "house") for x in listings)
    assert "Someone" not in json.dumps([x.to_row() for x in listings], default=str)


def test_old_listings_are_skipped():
    from datetime import datetime, timedelta, timezone

    from krf.models import Listing
    from krf.run import MAX_AGE_DAYS, fresh

    now = datetime(2026, 11, 29, tzinfo=timezone.utc)
    mk = lambda days: Listing("magicbricks", "1", "https://x", "1bhk", 9000, "t", posted_at=now - timedelta(days=days))
    assert fresh(mk(MAX_AGE_DAYS - 1), now) and not fresh(mk(MAX_AGE_DAYS + 1), now)
    assert fresh(Listing("magicbricks", "2", "https://x", "1bhk", 9000, "t"), now)



def test_facilities_from_details():
    from krf.normalize import facilities

    d = {"amenities": ["Lift", "Visitor Parking", "Air Conditioned", "Power Back Up"], "terms": ["24-hour security"]}
    assert facilities(d) == ["lift", "power", "ac", "security"]
    assert facilities({"parking": "1 Covered"}) == ["parking"]
    assert facilities({"parking": "None"}) == []


def _tg_post(n: int, text: str) -> str:
    return (
        f'<div data-post="RentinKolkata/{n}"><div class="tgme_widget_message_text js-message_text">{text}</div>'
        '<time datetime="2026-11-25T10:00:00+00:00"></time></div>'
    )


def test_telegram_reads_this_channels_rent_styles():
    page = "".join([
        _tg_post(801, "3 BHK flat for rent near Kudghat Metro<br/>RENT: 16K"),
        _tg_post(802, "2 BHK ground floor, Netaji Nagar<br/>Rent-₹15000"),
        _tg_post(803, "Shop for rent on the main road"),  # no kind of home: skipped
    ])
    got = {x.source_id: (x.kind, x.rent) for x in telegram.parse_channel_page(page)}
    assert got == {"RentinKolkata/801": ("3bhk", 16000), "RentinKolkata/802": ("2bhk", 15000)}


def test_telegram_walks_back_through_older_pages():
    class Fake:
        def __init__(self):
            self.urls = []

        def get(self, url):
            self.urls.append(url)
            n = 900 if "before" not in url else int(url.split("before=")[1]) - 1
            return _tg_post(n, "1BHK in Garia, rent 8000")

    f = Fake()
    out = list(telegram.fetch(f, pages=3))
    assert f.urls == [
        "https://t.me/s/RentinKolkata",
        "https://t.me/s/RentinKolkata?before=900",
        "https://t.me/s/RentinKolkata?before=899",
    ]
    assert len(out) == 3


def test_store_keeps_one_row_per_listing():
    from krf.store import unique
    a = Listing(source="magicbricks", source_id="1", source_url="u", kind="1bhk", rent=9000, title="a")
    b = Listing(source="magicbricks", source_id="1", source_url="u", kind="1bhk", rent=9500, title="b")
    c = Listing(source="squareyards", source_id="1", source_url="u", kind="1bhk", rent=9000, title="c")
    assert [x.title for x in unique([a, b, c])] == ["b", "c"]


def test_junk_pins_and_rents_are_cleaned():
    from krf.normalize import finish, sane
    x = finish(Listing(source="magicbricks", source_id="9", source_url="u", kind="1bhk", rent=15000, title="t",
                       locality="Behala", lat=0.0, lng=0.0, rent_max=15000))
    assert x.lat is not None and 21 <= x.lat <= 24 and x.loc_approx and x.rent_max is None
    assert not sane(Listing(source="magicbricks", source_id="8", source_url="u", kind="1bhk", rent=10_000_000, title="t"))
    # A ₹26 lakh "2 BHK rent" is a sale price; ₹60,000 for a 2 BHK is real.
    assert not sane(Listing(source="magicbricks", source_id="7", source_url="u", kind="2bhk", rent=2_600_000, title="t"))
    assert sane(Listing(source="magicbricks", source_id="6", source_url="u", kind="2bhk", rent=60_000, title="t"))
    assert not sane(Listing(source="magicbricks", source_id="5", source_url="u", kind="1bhk", rent=300_000, title="t"))


def test_a_blocked_site_warns_but_does_not_fail_the_run(monkeypatch, capsys):
    from krf import run
    from krf.http import Blocked
    from krf.models import Listing

    def fake(source, fetcher, max_pages):
        if source == "magicbricks":
            raise Blocked("HTTP 403")
        yield Listing("squareyards", "1", "https://x", "1bhk", 9000, "t")

    monkeypatch.setattr(run, "collect", fake)
    assert run.main(["--dry-run", "--source", "magicbricks", "--source", "squareyards"]) == 0
    assert "::warning::magicbricks: blocked: HTTP 403" in capsys.readouterr().out
    # Every site blocked: nothing new at all, so the run fails.
    assert run.main(["--dry-run", "--source", "magicbricks"]) == 1
