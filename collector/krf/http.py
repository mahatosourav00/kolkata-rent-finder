"""Polite HTTP: honest user-agent, robots.txt respected, fixed delay, no evasion.

If a site answers with a challenge or an error we stop and report it; we never
retry with disguises.
"""

from __future__ import annotations

import time
import urllib.error
import urllib.request
import urllib.robotparser
from urllib.parse import urlparse

UA = "KolkataRentFinderBot/0.1 (non-commercial rental search for Kolkata)"
DELAY_SECONDS = 2.5


class Blocked(Exception):
    """The site refused us (robots.txt, 403/406/429, or a challenge page)."""


class Fetcher:
    def __init__(self, delay: float = DELAY_SECONDS, timeout: float = 40):
        self.delay = delay
        self.timeout = timeout
        self._robots: dict[str, urllib.robotparser.RobotFileParser | None] = {}
        self._last = 0.0
        self.requests = 0

    def _robots_for(self, url: str) -> urllib.robotparser.RobotFileParser | None:
        u = urlparse(url)
        base = f"{u.scheme}://{u.netloc}"
        if base not in self._robots:
            rp = urllib.robotparser.RobotFileParser()
            try:
                req = urllib.request.Request(base + "/robots.txt", headers={"User-Agent": UA})
                with urllib.request.urlopen(req, timeout=self.timeout) as r:
                    rp.parse(r.read().decode("utf-8", "replace").splitlines())
                self._robots[base] = rp
            except urllib.error.HTTPError as e:
                # RFC 9309: 4xx = no restrictions, 5xx = assume full disallow.
                self._robots[base] = None if 400 <= e.code < 500 else False  # type: ignore[assignment]
            except Exception:
                self._robots[base] = False  # type: ignore[assignment]
        return self._robots[base]

    def allowed(self, url: str) -> bool:
        rp = self._robots_for(url)
        if rp is None:
            return True
        if rp is False:
            return False
        return rp.can_fetch(UA, url)

    def get(self, url: str) -> str:
        if not self.allowed(url):
            raise Blocked(f"robots.txt disallows {url}")
        wait = self._last + self.delay - time.monotonic()
        if wait > 0:
            time.sleep(wait)
        req = urllib.request.Request(
            url,
            headers={"User-Agent": UA, "Accept": "text/html,*/*;q=0.8", "Accept-Language": "en-IN,en;q=0.9"},
        )
        try:
            with urllib.request.urlopen(req, timeout=self.timeout) as r:
                body = r.read().decode("utf-8", "replace")
        except urllib.error.HTTPError as e:
            if e.code in (401, 403, 406, 429, 503):
                raise Blocked(f"HTTP {e.code} for {url}") from e
            raise
        finally:
            self._last = time.monotonic()
            self.requests += 1
        return body
