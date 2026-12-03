"""The Overture category table and the dedupe rules in scripts/fetch_places.py."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))

import fetch_places as fp  # noqa: E402


def osm(cat, lat, lng, name=""):
    return [fp.IDX[cat], lat, lng, name]


def ov(primary, lat, lng, name="", conf=0.9):
    return {"primary": primary, "lat": lat, "lng": lng, "name": name, "conf": conf}


def test_category_table_only_points_at_real_categories():
    assert set(fp.OVERTURE_CATS.values()) <= set(fp.IDX)
    assert fp.overture_category("Pharmacy") == "pharmacy"
    assert fp.overture_category("atms") == "atm"
    assert fp.overture_category("nightclub") is None
    assert fp.overture_category(None) is None


def test_search_kinds_are_all_known():
    assert set(fp.OVERTURE_SEARCH.values()) <= set(fp.SEARCH_KINDS)


def test_name_similarity():
    assert fp.similar_names("Apollo Pharmacy", "Apollo Pharmacy Salt Lake")
    assert not fp.similar_names("Apollo Pharmacy", "MedPlus")
    assert not fp.similar_names("", "MedPlus")


def test_overture_place_within_60m_of_osm_is_dropped():
    # ~44 m north of the OSM pharmacy: same place, whatever it is called.
    places = [osm("pharmacy", 22.5000, 88.3000, "Apollo")]
    merged, added = fp.merge_overture(places, [ov("pharmacy", 22.5004, 88.3000, "MedPlus")])
    assert added == 0 and len(merged) == 1


def test_150m_needs_a_similar_name():
    places = [osm("hospital", 22.5000, 88.3000, "City Hospital")]
    # ~110 m away
    same = ov("hospital", 22.5010, 88.3000, "City Hospital Branch")
    other = ov("hospital", 22.5010, 88.3000, "Other Clinic")
    assert fp.merge_overture(places, [same])[1] == 0
    assert fp.merge_overture(places, [other])[1] == 1


def test_dense_categories_skip_places_within_400m_but_others_do_not():
    places = [osm("atm", 22.5000, 88.3000, "SBI")]
    near_atm = ov("atms", 22.5025, 88.3000, "HDFC")  # ~280 m
    far_atm = ov("atms", 22.5050, 88.3000, "Axis")  # ~550 m
    near_college = ov("college", 22.5025, 88.3000, "Some College")
    merged, added = fp.merge_overture(places + [osm("college", 22.5000, 88.3000, "Old College")], [near_atm, far_atm, near_college])
    assert added == 2
    assert {p[3] for p in merged} >= {"Axis", "Some College"} and "HDFC" not in {p[3] for p in merged}


def test_far_places_are_kept_and_other_categories_do_not_block():
    places = [osm("pharmacy", 22.5000, 88.3000, "Apollo")]
    far = ov("pharmacy", 22.5100, 88.3000, "Apollo")  # ~1.1 km
    cafe_next_door = ov("hospital", 22.5000, 88.3001, "City Hospital")
    merged, added = fp.merge_overture(places, [far, cafe_next_door])
    assert added == 2 and len(merged) == 3


def test_low_confidence_unmapped_and_unnamed_parks_are_skipped():
    rows = [
        ov("pharmacy", 22.6, 88.2, "Low", conf=0.5),
        ov("nightclub", 22.6, 88.21, "Club"),
        ov("park", 22.6, 88.22, ""),
        ov("pharmacy", 22.6, 88.23, "Good"),
    ]
    merged, added = fp.merge_overture([], rows)
    assert added == 1 and merged[0][3] == "Good"


def test_overture_transport_is_dropped_when_osm_has_a_stop_within_150m():
    places = [osm("metro", 22.5000, 88.3000, "Kavi Subhash")]
    near = ov("metro_station", 22.5008, 88.3000, "Kavi Subhash Metro Station")
    different_name_still_dropped = ov("metro_station", 22.5008, 88.3000, "Something else")
    assert fp.merge_overture(places, [near, different_name_still_dropped])[1] == 0


def test_search_index_has_named_places_deduped_and_best_first():
    raw = {"elements": [
        {"lat": 22.58, "lon": 88.43, "tags": {"name": "Infinity Tower", "building": "office"}},
        {"lat": 22.58, "lon": 88.43, "tags": {"name": "Unnamed?", "building": "yes"}},
        {"center": {"lat": 22.57, "lon": 88.42}, "tags": {"name": "Eco Tech Park", "office": "it"}},
    ]}
    places = [osm("college", 22.5, 88.3, "Jadavpur University"), osm("college", 22.5, 88.31, "")]
    overture = [
        ov("corporate_office", 22.5801, 88.4301, "Infinity Tower Salt Lake", conf=0.8),  # same place as OSM
        ov("coworking_space", 22.59, 88.44, "WeWork", conf=0.75),
        ov("corporate_office", 22.60, 88.45, "Shaky", conf=0.4),
    ]
    rows = fp.build_search(raw, places, overture)
    names = [r[2] for r in rows]
    assert names.count("Infinity Tower") == 1 and "Infinity Tower Salt Lake" not in names
    assert "WeWork" in names and "Shaky" not in names and "Unnamed?" not in names
    assert "Jadavpur University" in names
    kinds = {r[2]: fp.SEARCH_KINDS[r[3]] for r in rows}
    assert kinds["Eco Tech Park"] == "Tech park" and kinds["WeWork"] == "Coworking"
    assert rows[0][2] == "Infinity Tower" or rows[0][2] == "Eco Tech Park"  # OSM (confidence 1) first
