# Listing sources: what we collect and why

Probed 2026-11-28 with `scripts/probe_sources.py`: one plain request per URL, an honest user-agent, robots.txt checked, no bot-check evasion.

**Rule:** a source is crawled only if robots.txt allows it *and* a normal request returns real listings. If we get a challenge, a 403/406 or a hang, the source becomes a deep link. We never solve CAPTCHAs, rotate proxies, use a headless browser to get past bot checks, or log in.

**What we store:** facts only (type, rent, area, coordinates, posted date, furnishing, tenant preference, poster type) and the source URL. We store **no** names, phone numbers, photos or descriptions, and every card links back to the original listing.

| Source | robots.txt | Plain fetch | Decision |
|---|---|---|---|
| Magicbricks: rent search (`/property-for-rent/residential-real-estate?cityName=Kolkata`) | robots.txt itself returns 403. RFC 9309 treats a 4xx robots.txt as no restrictions | 200, about 17,600 Kolkata rentals, 30 per page, up to 50 pages | **Crawl.** Listings come from the embedded `SERVER_PRELOADED_STATE_` JSON |
| Magicbricks: PG (`/pg-in-kolkata-pppfr`, pages at `/page-N`) | same | 200, about 3,000 PGs, data in card attributes | **Crawl** |
| Square Yards: rent (`/rent/property-for-rent-in-kolkata`) | allowed | 200, about 600 listings (about 250 homes, the rest commercial), schema.org `RentAction` and `Apartment` data | **Crawl** |
| PropertyWala: homes for rent (`/properties/type-residential/for-rent/location-kolkata_west_bengal`) | allowed | 200, about 80 homes, HTML cards plus map markers (pins rounded to about 1 km, so treated as approximate) | **Crawl** (added 2026-11-29) |
| OLX (`/kolkata_g4157275/for-rent-houses-apartments_c1723`, about 2,270 homes; `pg-guest-houses_c1449`, about 160 PGs) | allows category search pages | Re-probed 2026-11-29: answers a request whose name has no "Bot" in it, but every request from our crawler's real name (`KolkataRentFinderBot`) hangs until it times out. That is OLX turning declared bots away | Deep link. We don't rename the crawler to get past it |
| realestateindia.com | allowed | 200, but no page links to follow | Not yet |
| Quikr, Sulekha, IndiaProperty, PropTiger, NestAway, Colive | — | 404, 503 or no Kolkata rent pages | Excluded |
| 99acres | **disallows** our crawler | 403 (re-probed 2026-11-29) | Deep link. Getting in would mean disguising the request or evading its bot checks, which we don't do |
| Housing.com | — | 406 | Deep link |
| Makaan | — | 406 | Deep link |
| CommonFloor | **disallows** our crawler | 403 | Excluded |
| NoBroker | allowed | Redirects to the home page (no Kolkata section) | Excluded |
| Reddit r/kolkata | **disallowed** | 403 | Excluded; the official API needs an approved app |
| Stanza Living, Zolo | — | No Kolkata pages (Stanza's `/kolkata` shows Bengaluru PGs) | Excluded |
| Facebook groups and pages | `Disallow: /` for all other crawlers; login needed; terms forbid automated collection | — | **Share-to-app**, paste a link, and a groups directory. Pages the user's own team runs could be read through Meta's official API with the page admin's consent |
| Telegram public channels (`t.me/s/<channel>`) | no robots.txt (404), so no limits | Web preview of the newest 20 posts, older ones at `?before=<id>` | **Crawl**: [@RentinKolkata](https://t.me/s/RentinKolkata) ("Flats and Flatmates Kolkata", about 3,500 subscribers), 4 pages a run. A post is kept only if it names a kind of home, a rent and a Kolkata area. Groups such as @FlatsAndFlatmatesKolkata and @flatrentwithout_brokery have no public preview, so they can't be read. Some Indian internet providers block t.me; the collector runs on GitHub's servers, which can reach it |

**Re-probing:** sites change. If an adapter's health check in `source_runs` turns red, run `python scripts/probe_sources.py` again before changing any code.

**Takedown:** any site or poster can ask for removal through the contact on the About page. We then delete the rows and turn off the adapter.


## What we keep from each listing (updated)

From the public search pages only (no logins, no detail pages): rent, deposit, maintenance, size,
floor, bathrooms, balconies, parking, facing, flooring, building age, power and water status,
amenities, landmarks the listing names, availability, who can stay, owner or broker, and links to
the listing's photos. Terms such as "no brokerage", "lock-in 11 months" or "electricity Rs 8 per
unit" are read out of the description as short labels; the description itself, names and phone
numbers are never stored. Photos are shown straight from the portal with credit and can be
switched off per portal with `VITE_PORTAL_PHOTOS_OFF`.

## Coverage (measured 2026-11-29)

Magicbricks shows 50 pages of 30 per search, so we split Kolkata by bedrooms and budget into
10 searches that each fit; together they reach all of its about 8,000 home rentals (the rest of
its 17,600 Kolkata rentals are offices, shops and warehouses, which we skip). A full run is about
290 rent pages and up to 100 PG pages, roughly 16 minutes at one request every 2.5 s.

Listings first posted more than 45 days ago are skipped (`MAX_AGE_DAYS` in `collector/krf/run.py`
and `web/src/lib/filters.ts`).
