from __future__ import annotations

from dataclasses import asdict, dataclass, field
from datetime import datetime

KINDS = ("rk", "1bhk", "2bhk", "3bhk", "4bhk", "pg", "shared", "house")


@dataclass
class Listing:
    """One normalised rental listing. Facts only: no names, phones, photos or copied text."""

    source: str
    source_id: str
    source_url: str
    kind: str
    rent: int
    title: str
    rent_max: int | None = None
    deposit: int | None = None
    locality: str | None = None
    area_slug: str | None = None
    lat: float | None = None
    lng: float | None = None
    furnishing: str | None = None  # unfurnished | semi | full
    gender: str | None = None  # any | male | female
    tenant_pref: str | None = None  # any | family | bachelors
    poster_kind: str | None = None  # owner | agent | operator | tenant
    size_sqft: int | None = None
    food_included: bool | None = None
    posted_at: datetime | None = None
    expires_at: datetime | None = None
    # True when the source gave no usable pin and we placed it near the area centre.
    loc_approx: bool = False
    # Metres to the nearest metro station, railway station and hospital (None: none within 2 km).
    metro_m: int | None = None
    rail_m: int | None = None
    hospital_m: int | None = None
    # Further facts from the source (floor, bathrooms, charges, amenities, photo links...).
    details: dict = field(default_factory=dict)
    extra: dict = field(default_factory=dict, repr=False)

    def __post_init__(self) -> None:
        if self.kind not in KINDS:
            raise ValueError(f"unknown kind {self.kind!r}")

    def to_row(self) -> dict:
        row = asdict(self)
        row.pop("extra")
        for k in ("posted_at", "expires_at"):
            if row[k] is not None:
                row[k] = row[k].isoformat()
        if row["lat"] is not None:
            row["lat"] = round(row["lat"], 4)
            row["lng"] = round(row["lng"], 4)
        row["title"] = row["title"][:160]
        if row["locality"]:
            row["locality"] = row["locality"][:120]
        return row
