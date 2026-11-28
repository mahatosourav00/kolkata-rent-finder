"""Public Telegram channels via their public web preview (t.me/s/<channel>).

Only channels listed in CHANNELS are read. Posts are free text, so we keep a
post only when the parser finds a rent, a kind and a Kolkata-area match.
"""

from __future__ import annotations

import html
import re
from collections.abc import Iterator

from ..http import Fetcher
from ..models import Listing
from ..normalize import finish, kind_label, parse_date, parse_free_text

# Public channels with a web preview (t.me/s/<name>); see docs/sources.md for how they were chosen.
# Telegram groups (chats) have no public preview, so only channels can go here.
CHANNELS: list[str] = [
    "RentinKolkata",  # "Flats and Flatmates Kolkata", about 3,500 subscribers (checked 2026-11-29)
]
PAGES_PER_CHANNEL = 4  # 20 posts a page: enough to reach back past the 45-day cut-off

_MSG = re.compile(
    r'data-post="([^"]+)".*?<div class="tgme_widget_message_text[^"]*"[^>]*>(.*?)</div>.*?<time[^>]*datetime="([^"]+)"',
    re.S,
)
_TAG = re.compile(r"<[^>]+>")


def parse_channel_page(page_html: str) -> list[Listing]:
    out: list[Listing] = []
    for post_id, body, when in _MSG.findall(page_html):
        text = html.unescape(_TAG.sub(" ", body.replace("<br/>", "\n").replace("<br>", "\n")))
        p = parse_free_text(text)
        if not (p["rent"] and p["kind"] and p["area_slug"]):
            continue
        listing = Listing(
            source="telegram",
            source_id=post_id,
            source_url=f"https://t.me/{post_id}",
            kind=p["kind"],
            rent=p["rent"],
            deposit=p["deposit"],
            title=f"{kind_label(p['kind'])} for rent (Telegram post)",
            area_slug=p["area_slug"],
            gender=p["gender"],
            furnishing=p["furnishing"],
            posted_at=parse_date(when),
        )
        out.append(finish(listing))
    return out


_POST_ID = re.compile(r'data-post="[^"/]+/(\d+)"')


def oldest_id(page_html: str) -> int | None:
    ids = [int(n) for n in _POST_ID.findall(page_html)]
    return min(ids) if ids else None


def fetch(fetcher: Fetcher, pages: int = PAGES_PER_CHANNEL) -> Iterator[Listing]:
    for ch in CHANNELS:
        url = f"https://t.me/s/{ch}"
        for _ in range(pages):
            page_html = fetcher.get(url)
            yield from parse_channel_page(page_html)
            before = oldest_id(page_html)
            if not before or before <= 1:
                break
            url = f"https://t.me/s/{ch}?before={before}"
