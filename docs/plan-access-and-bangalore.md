# Plan: better "how far is my place" + Bangalore

Written 2026-12-03. Execute phase by phase; each phase is one PR and must leave the app working.
Decisions already taken with the owner:

- **Order:** access fixes first (Phase 1), then multi-city groundwork (Phase 2), then Bangalore (Phase 3).
- **Cities:** one app, one Supabase database, one collector, with a city switcher. URLs become
  `/kolkata/...` and `/bangalore/...`; every old URL redirects to its `/kolkata/...` form.
- **Access fixes chosen:** pin-drop / paste-a-link for "my place", Overture Maps places, real travel times.
  (Several saved places was **not** chosen; keep `MyPlace` a single place.)
- **Still open (ask the owner before Phase 2 ships):** the new city-neutral name (placeholder: "Rent Finder"),
  and whether to rename the GitHub repo / Pages project.

House rules that still apply: free tiers only, no sign-in, nothing about the user's place leaves the phone
except the coordinates sent to the routing proxy (say so in the UI), polite collecting (robots.txt, 2.5 s/page,
honest user agent), facts only, credit OSM / Overture.

---

## Phase 1 — "How far is my place?" (Kolkata, ships alone)

The user problem: their office/college often isn't on OpenStreetMap, so search can't find it, and even when
it can, the app only shows a straight-line distance.

### 1A. Set "my place" without needing it to be on a map  (`web/src/components/MyPlacePicker.tsx`, `web/src/lib/myplace.ts`, `web/src/components/MapView.tsx`)

1. **Paste a link or coordinates.** In the search box, before running `searchLocal`, try `parseLocation(text)`
   (new, in `myplace.ts`, with unit tests in `web/src/lib/myplace.test.ts`). Accept:
   - plain `22.5726, 88.3639` (also with `°`, `N`/`E`, no space);
   - Google Maps URLs: `@lat,lng,zoom`, `!3d<lat>!4d<lng>` (prefer this over `@` when both exist — it is the
     place, `@` is the viewport), `?q=lat,lng`, `query=`, `ll=`, `destination=`, `daddr=`;
   - OSM URLs: `#map=z/lat/lng`, `mlat=&mlon=`;
   - Apple Maps `ll=` / `q=`.
   Reject anything outside the city's box (Phase 1: the Kolkata `BBOX` already in `fetch_places.py`;
   move it into a shared constant). Show the hit as "Pinned location" with an editable label
   (default "My place").
2. **Short links** (`maps.app.goo.gl/...`, `goo.gl/maps/...`) can't be expanded in the browser (CORS).
   Expand them in the Pages Function from 1C: `GET /api/expand?u=<url>`. Only allow those two hosts,
   follow at most 5 redirects with `redirect: 'manual'`, return only the final URL; the client then runs
   `parseLocation` on it. If it fails, tell the user: "Open the link, then copy the full address from the
   browser bar."
3. **Pick on the map.** New button "Pick on the map" in the picker. It closes the sheet and puts `MapView`
   in a pick mode: crosshair in the centre of the screen, a bar at the bottom "Move the map to your place —
   Use this spot / Cancel". On confirm, `setMyPlace({label, lat, lng})` with the map centre. (Centre-crosshair
   works better on phones than tap-to-drop.) Add a `pickMode` prop/callback to `MapView`; keep the listing
   click handlers disabled while picking.
4. Copy changes: placeholder "Name, address, or paste a Google Maps link"; under the box, a one-line tip:
   "Can't find it? Paste its Google Maps link, or pick it on the map."
5. Show "my place" as a distinct marker on the map (star or briefcase), always visible when set.

### 1B. Overture Maps places (denser than OSM in India)  (`scripts/fetch_places.py`, `.github/workflows/places.yml`, `web/src/lib/places.ts`, `collector/krf/places.py`)

Overture Places is open data (CDLA-Permissive-2.0) built from Meta, Microsoft and Foursquare sources.

1. In `fetch_places.py`, after the OSM queries, download Overture places for the same bbox with the
   official CLI: `pip install overturemaps` in the workflow (keep the script runnable without it:
   `--no-overture` flag, and skip with a warning if the import fails), then
   `overturemaps download --bbox=W,S,E,N -f geojson --type=place -o <tmp>`.
2. Keep rows with `confidence >= 0.7` (measure: print counts at 0.5/0.6/0.7/0.8 with `--check` and pick
   the lowest that doesn't look junky on a manual sample of 30 rows; write the choice in the script).
3. Map Overture `categories.primary` to our 15 categories with an explicit table in the script
   (e.g. `pharmacy`→pharmacy, `hospital`→hospital, `atms`/`bank`→atm, `supermarket`/`grocery_store`→grocery,
   `gym`→gym, `park`→park, `college_university`→college, `school`/`high_school`/`elementary_school`→school,
   `police_department`→police, `bus_station`→bus, `metro_station`→metro, `train_station`→rail,
   `medical_center`/`doctor`/`clinic`→clinic). Print the top 50 unmapped categories with `--check` and
   adjust the table once, by hand. Do **not** take transport stops from Overture if OSM already has the
   station within 150 m.
4. **Dedupe:** drop an Overture place if an OSM place of the same category is within 60 m, or within 150 m
   with a similar name (lowercase, strip punctuation, token overlap ≥ 0.5). OSM wins.
5. **New "search-only" index** — this is what fixes "my office isn't there": write
   `data/search_places.json` with named Overture + OSM places in categories people commute to
   (offices, corporate campuses, tech parks, coworking, universities, colleges, hospitals, malls, government
   offices). Format `[[lat, lng, name, kindIndex], ...]` with a `kinds` header. `searchLocal` lazy-loads
   it only when the picker opens. Budget: keep it under ~400 KB gzipped per city; if bigger, drop
   lowest-confidence rows first.
6. Keep `places.json` format unchanged (the app and `collector/krf/places.py` already read it); add a
   per-place source flag only if needed for attribution. Budget: ≤ 2× today's size; check gzip size.
7. Attribution: map credit and the Nearby footnote become "© OpenStreetMap contributors, Overture Maps
   Foundation". Update README "Where the data comes from".
8. Nearby wording (`web/src/components/Nearby.tsx`): "None mapped within 2 km" → "None found on open
   maps within 2 km — check on Google Maps" with a link to a Google Maps search for that category near the pin.
9. Tests: extend `web/src/lib/places.test.ts` if the format changes; add a small Python test for the
   category map and dedupe in `collector/tests/` (or `scripts/test_fetch_places.py`).

### 1C. Real travel times  (new `functions/api/[[path]].ts`, new `web/src/lib/travel.ts`, list/detail/sort UI)

Service: **OpenRouteService** (free key; ~500 matrix + 2,000 directions requests a day, matrix up to 3,500
cells). The key must not ship to the browser, so put it behind a **Cloudflare Pages Function**
(free; the Pages project builds from the repo root, so the folder is `functions/` at the repo root).
Secret `ORS_API_KEY` in the Pages project settings. Valhalla/OSRM public demo servers were ruled out:
their policies forbid production traffic from a public website.

1. `functions/api/[[path]].ts` routes:
   - `POST /api/matrix {profile, from:[lat,lng], to:[[lat,lng],...]}` → ORS `/v2/matrix/{profile}`;
     profiles allowed: `driving-car`, `cycling-regular`, `foot-walking`, `driving-hgv` not allowed.
     Max 100 destinations. Round `from` to 3 decimals (~100 m) and use it in the cache key; cache responses
     with the Cache API for 30 days.
   - `GET /api/route?profile=&from=&to=` → ORS directions summary only (distance, duration), cached the same way.
   - `GET /api/expand?u=` (from 1A).
   - Reject requests whose points are outside the supported cities' boxes. Return `503 {busy:true}` when ORS
     says the quota is used up.
2. `web/src/lib/travel.ts`:
   - When "my place" is set (or changes), make **one** matrix call per mode the user looks at:
     my place → all area centres (~70 now, ~100 per city later). Cache in `localStorage` keyed by
     `profile|rounded place`. This gives every listing an **area-level** time → enables
     "Sort: shortest trip" across all listings (replace or sit beside "nearest to my place" in `sorts.ts`).
   - For a listing's own time, use `area time × (listing straight-line / area-centre straight-line)`
     clamped to [0.7, 1.4] — label it "about". On the listing page, a "Exact trip time" fetch via
     `/api/route` for that one pin (only when the detail opens; cached).
   - **Fallback** when the proxy is busy/offline: straight line × 1.35 at city average speeds
     (car 22 km/h, bike 14, walk 4.5 — constants in one place), labelled "rough estimate".
3. UI:
   - Listing rows: replace "6.2 km" with "≈ 25 min drive · 6.8 km" (mode chosen in the picker:
     Drive / Bike / Walk; default Drive, remember choice).
   - Listing detail: the trip line, plus the existing Google Maps transit link renamed
     "Bus/metro time on Google Maps". Transit times are not computed by us (no Kolkata GTFS).
   - Area page `hubTrips`: reuse the same matrix call for hubs so `data/commutes.json` is no longer needed
     (leave the file and script in place until Phase 2, then delete).
   - Privacy note under the picker: "Saved on this phone. To work out trip times, only the map point is sent
     to our route service (OpenRouteService)." Update About/README.
4. Tests: `travel.test.ts` for the estimate/clamp/fallback maths; a test for the sort.

**Phase 1 done when:** a place can be set by link, coordinates or map pick; Overture places appear in Nearby
and search; every listing shows a trip time with a mode switch; sort by shortest trip works; the app still
works with the proxy down (estimates shown); `npm --prefix web test` and collector tests pass.

---

## Phase 2 — Multi-city groundwork (Kolkata only, no visible Bangalore yet)

Goal: after this phase, adding a city is data + config, no code edits scattered around.

1. **City config.** New `data/cities.json`:
   `{slug, name, state, centre:[lng,lat], zoom, bbox:[S,W,N,E], nominatimViewbox, subreddit, rentPerSqft:[min,max], brokerageNote, depositNote, hubs:[...], zones:[...], portals:{...}, telegram:[...]}`.
   Move per-city data into `data/<city>/areas.json`, `data/<city>/places.json`, `data/<city>/search_places.json`.
   `web/src/lib/city.ts` exposes `useCity()` (from the route) and the config; `collector/krf/cities.py` the same
   for Python.
2. **Remove every hard-coded Kolkata.** Work through this list (from `grep -ri kolkata`):
   `MapView.tsx` (centre, "Whole city" button), `myplace.ts` (Nominatim viewbox), `hubs.ts`, `areas.ts` (zones),
   `portals.ts`, `ReviewLinks.tsx`, `costs.ts` (brokerage note), `sorts.ts` (₹/sq ft range), `Presets.tsx`,
   `Guide.tsx`, `AreaSearch.tsx`, `ListingRows.tsx`, `Search.tsx` (title, CSV name), `Shell.tsx` (wordmark),
   `About.tsx`, `Safety.tsx`, `Saved.tsx`, `index.html`, `vite.config.ts` (PWA manifest), and on the collector
   side `http.py` (UA → `RentFinderBot/0.2 (non-commercial rental search; <repo url>)`), `normalize.py`
   (pin box + `RENT_CAP` per city), `run.py`, each source in `collector/krf/sources/`. Add a test that greps
   `web/src` and `collector/krf` for "kolkata" outside config/data and fails if found.
3. **Routes** (`web/src/main.tsx`): `/:city/`, `/:city/l/:id`, `/:city/areas`, `/:city/areas/:slug`;
   `/safety`, `/saved`, `/about` stay global. `/` → last-used city (localStorage) or a small city chooser.
   Old paths (`/l/:id`, `/areas/...`, `/?filters`) redirect to `/kolkata/...` keeping the query string —
   shared WhatsApp links must keep working. City switcher in `Shell.tsx`.
4. **Per-city phone storage:** my-place key becomes `krf-my-place:<city>`; migrate the old key to Kolkata.
   Saved shortlist entries store their city.
5. **Database** — new `supabase/migrations/0011_cities.sql`:
   - `listings.city text not null default 'kolkata' check (city in ('kolkata','bangalore'))`;
   - replace the lat/lng checks with India-wide bounds (lat 6–37, lng 68–98);
   - index `(city, status)`; `area_rent_stats()` returns and groups by `city`;
   - `source_runs.city`; check `area_reviews`/other `area_slug` users — area slugs must be unique across cities
     (add a test over `data/*/areas.json`).
   - Web queries in `data.ts` all add `.eq('city', city)`.
6. **Preview mode:** `web/public/sample-listings.json` → `web/public/samples/kolkata.json`.
7. **Workflows:** `places.yml` loops over cities; `collect.yml` becomes a matrix over cities
   (`python -m krf.run --city kolkata`), each job within the 45-min limit.
8. Rename brand once the owner picks a name. README rewritten for multiple cities.
9. **Serve map points from a static file on Cloudflare R2, not from Supabase** (do this before Phase 3).
   Why: Supabase's free plan includes 5 GB of outgoing data a month. Today `mapPoints()` in `web/src/lib/data.ts`
   pulls every matching listing straight from Supabase on each map load and each filter change: about
   500 bytes per listing (measured on the sample), ~5.5 MB raw / ~0.7 MB gzipped for Kolkata's ~11,000 listings.
   That allows only a few hundred visits a day, fewer with Bangalore. R2's free tier has free egress, 10 GB
   storage and 10M reads a month.
   - **Collector** (`collector/krf/run.py`, new `collector/krf/snapshot.py`): at the end of each run, per city,
     read all active, unexpired listings from Supabase with the `POINT_COLUMNS` fields plus the fields that
     `matches()` in `web/src/lib/filters.ts` needs (gender, details.has, etc. — check that function), and
     write a compact file: `{"updated": ISO, "cols": [...], "rows": [[...], ...]}` (arrays, not objects; drop
     nulls at the end of rows; round lat/lng to 5 decimals). Gzip it and upload as `points/<city>.json` with
     `Content-Encoding: gzip`, `Content-Type: application/json`, `Cache-Control: public, max-age=900`.
     Upload with the S3-compatible API (R2 supports SigV4); stdlib-only signing is ~40 lines, or add `boto3`
     to the collector's dependencies — either is fine, keep it small. Secrets in GitHub Actions:
     `R2_ACCOUNT_ID`, `R2_ACCESS_KEY_ID`, `R2_SECRET_ACCESS_KEY`, `R2_BUCKET`. A failed upload logs a warning
     and must not fail the run (the old file stays up).
   - **Serving:** R2 bucket with a public custom domain or the `r2.dev` URL, behind Cloudflare's cache;
     CORS allowing the site's origin. The app reads its URL from `VITE_POINTS_URL`
     (e.g. `https://points.<domain>/points/{city}.json`).
   - **App** (`data.ts`): `mapPoints()` fetches the city's file once per session (keep it in memory; re-fetch
     if older than 15 min), expands rows into `Listing` objects, and filters with `matches(l, f)` — the same
     path preview mode already uses. Keep the Supabase query as a fallback when the file fails to load or
     `VITE_POINTS_URL` is unset. Count shown in the UI comes from the filtered array.
   - Supabase is still used for listing detail, rent history/trend, area stats and source runs (all small).
   - **Database tidy-up:** add a scheduled delete (in the collector run) for rent-history rows older than
     12 months and listings expired more than 60 days ago, so the database stays well under the 500 MB free limit.
   - README "Put it online" gets an R2 section (create bucket, public domain, CORS, API token scoped to the bucket).
   - Test: a Python test for the snapshot row format; a web test that expanding rows + `matches()` gives the same
     result as the sample-mode path.

**Phase 2 done when:** the live Kolkata site behaves exactly as before under `/kolkata/...`, old links redirect,
the map loads from the R2 file (Supabase only for details/stats), all tests pass, and the "no hard-coded kolkata"
test is green.

---

## Phase 3 — Bangalore

1. **Probe sources first** (`scripts/probe_sources.py --city bangalore`) and record results in `docs/sources.md`:
   - Magicbricks: `cityName=Bangalore`, PGs at `/pg-in-bangalore-pppfr`. Bangalore has many more listings than
     Kolkata; re-measure the bedroom × budget segments so none hits the 50-page cap (add more budget splits).
     If one run would pass ~40 minutes, split Bangalore into two collector jobs.
   - Square Yards: `/rent/property-for-rent-in-bangalore`.
   - PropertyWala: `location-bangalore_karnataka`.
   - Telegram: find public channels with a `t.me/s/` preview for Bangalore flats/flatmates; keep only ones with
     real rent posts; same "kind + rent + area" rule.
   - Linked-only portals: 99acres, Housing, NoBroker, OLX Bangalore URLs.
   Update fixtures and parser tests for any Bangalore page differences.
2. **Areas** `data/bangalore/areas.json`: ~90 areas with aliases and centres, zones e.g. central, east
   (Whitefield, Marathahalli, KR Puram, Mahadevapura), south-east (Koramangala, HSR, Bellandur, Sarjapur Road,
   Electronic City), south (Jayanagar, JP Nagar, BTM, Banashankari), north (Hebbal, Yelahanka, Thanisandra,
   Hennur), west (Rajajinagar, Vijayanagar, Malleshwaram, Yeshwanthpur). Include common spellings
   ("Bengaluru", "BTM 2nd Stage", "HSR Layout Sector 2", "Marathalli", "ECity", "Kundanahalli").
   Coordinates from OSM; check each with a quick map look.
3. **Hubs:** Whitefield (ITPL), Electronic City, Manyata Tech Park, Bellandur (ORR / Ecospace), Bagmane Tech Park,
   Koramangala, MG Road, Majestic (KSR station), Kempegowda Airport.
4. **City settings:** bbox around BBMP + Electronic City + Whitefield + airport; ₹/sq ft range; rent caps;
   `costs.ts` notes — Bangalore deposits are commonly several months' rent (verify current norms from a couple of
   sources and word it as "commonly", not a rule); subreddit `r/bangalore`; presets (IT commuters, students,
   PG for women near tech parks).
5. **Places:** run `fetch_places.py --city bangalore` (OSM + Overture); Namma Metro lines and colours from OSM;
   drop the ferry category from that city's UI when it has no places.
6. **Sample file** `web/public/samples/bangalore.json` from a dry run (`krf.run --city bangalore --dry-run`).
7. Add Bangalore to the switcher, `cities.json`, the DB check, the routing proxy's allowed boxes; update
   README, About and Safety (any Kolkata-only scam advice gets a Bangalore equivalent or is made general).

**Phase 3 done when:** a dry run produces sensible Bangalore listings with areas assigned for ≥ 85% of them,
the map, Nearby, trip times and area pages work for Bangalore, and Kolkata is unchanged.

---

## Notes for the executor

- One PR per phase (Phase 1 may be split 1A / 1B / 1C). Run `npm --prefix web test`,
  `npm --prefix web run build` and `cd collector; uv run --group dev pytest -q` before each commit.
- Check UI changes in the preview (`.claude/launch.json`) on a phone-sized viewport.
- Don't add sign-in, analytics or any store of user locations.
- If a source's robots.txt or a site's behaviour says no, make it a link instead — never work around it.
