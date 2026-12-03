# Kolkata Rent Finder

Flats, PGs and shared rooms for rent in and around Kolkata, gathered from several sites into one map that works on any phone. There is nothing to download: it is a website that can be added to the home screen like an app (a PWA).

It is built for people hunting for a room in Kolkata: students, people moving for work, families, and friends helping them look. The whole thing runs on free tiers.

## What it does

**Find**
- A full-screen map of Kolkata and around with the rent on every pin, clustered when zoomed out. It has street, satellite and 3D views, plus light and dark themes.
- Metro lines, plus metro stations, railway stations, bus stops, markets, hospitals and more from OpenStreetMap and Overture Maps.
- Filters:
  - kind of place: 1 RK, 1 to 4+ BHK, PG, shared room
  - area and rent range (from and up to)
  - close to a metro station, a railway station or a hospital
  - must-have facilities: lift, power backup, parking, AC, security
  - who it's for (women or men), furniture, how recently it was posted, which site it came from, and owners only (no brokers)
- Sort by newest, cheapest, or nearest to a place you choose (your office or college).
- Every search lives in the link, so it can be sent on WhatsApp as it is.

**Decide**
- Each listing has:
  - photos
  - size, floor, bathrooms, balconies, parking, facing, building age, water and power
  - the building's amenities
  - terms read from the description, such as "No brokerage", "Lock-in 11 months" or "Electricity ₹8 per unit"
  - a **move-in cost** estimate: deposit, brokerage and the first month's rent
- A **fair-price check** compares the rent with similar places in the same area.
- **What's nearby**, with walking times, and the trip time to Sector V, Howrah, Sealdah and other hubs.
- **Area pages** show the rent range and trend, the facilities around, and links to what residents say about the area on Google Maps and Reddit (reviews are linked, never copied).
- A **shortlist** with side-by-side compare (rent, move-in cost, brokerage, floor, bathrooms, distances).

**Safety**
- A page on common rental scams (token-advance fraud, fake owners).
- Brokers are labelled as brokers.

There is no sign-in: the app only reads. Nobody can post, so there is nothing to moderate.

## Where the listings come from

| Source | How | Notes |
|---|---|---|
| Magicbricks | Collected every 6 hours | All of its roughly 8,000 Kolkata home rentals, plus about 3,000 PGs |
| Square Yards | Collected | About 250 homes |
| PropertyWala | Collected | About 80 homes. Its pins are rounded to about 1 km, so they're shown as approximate |
| Telegram: [Flats and Flatmates Kolkata](https://t.me/s/RentinKolkata) | Collected | A post is kept only if it names a kind of home, a rent and an area |
| 99acres, Housing.com, OLX, NoBroker, Facebook groups | Linked only | "Search this area on…" buttons open the site with your filters filled in |

Listings first posted more than 45 days ago are left out. A listing drops off 4 days after its site stops showing it.

[docs/sources.md](docs/sources.md) records, for every site checked, what its robots.txt allows, what a plain request returned, and the decision.

### Ground rules for collecting

The collector is polite and honest:
- It respects robots.txt and fetches one page every 2.5 seconds.
- It sends a clear name: `KolkataRentFinderBot/0.1`.
- It never logs in, solves CAPTCHAs, uses proxies or pretends to be a browser. A site that refuses it becomes a link instead.

It stores facts only: kind, rent, deposit, area, size, floor and so on. It never stores names, phone numbers or copied descriptions; terms such as "no brokerage" are read out of a description as short labels. Portal photos are shown straight from the portal's own servers with credit, never copied, and can be switched off per site (see below). Every listing links back to the original, and takedown requests are honoured.

## How it's built

```mermaid
flowchart LR
  subgraph GitHub Actions
    C[collector<br/>every 6 hours] --> S[(Supabase<br/>Postgres)]
    P[places refresh<br/>weekly] --> D[data/places.json]
  end
  S --> W[Web app on<br/>Cloudflare Pages]
  D --> W
  O[OpenFreeMap tiles<br/>Esri imagery] --> W
```

| Folder | What's in it |
|---|---|
| `web/` | The app: Vite, React 19, TypeScript, react-router, MapLibre GL with OpenFreeMap tiles, vite-plugin-pwa |
| `collector/` | Python (standard library only, run with `uv`): one adapter per site, a normaliser, area matching, and the Supabase writer |
| `collector/krf/sources/` | `magicbricks.py`, `squareyards.py`, `propertywala.py`, `telegram.py` |
| `data/areas.json` | About 70 areas of Kolkata and around, with name aliases and centres. Shared by the collector and the app |
| `data/places.json` | Stations, bus stops, markets, hospitals and more, plus the metro lines, from OpenStreetMap and Overture Maps |
| `data/search_places.json` | Named offices, tech parks, colleges, hospitals and malls, used only by the "my place" search |
| `data/commutes.json` | Optional car times from each area to the main hubs |
| `supabase/migrations/` | Tables, row-level security, reports, caps and summaries (0001 to 0010) |
| `.github/workflows/` | `collect.yml` (every 6 hours), `places.yml` (weekly), `test.yml` (every push) |
| `scripts/` | `probe_sources.py` re-checks which sites can be collected; `fetch_places.py` refreshes places; `area_commutes.py` builds commute times |
| `docs/sources.md` | The record of what each site allows and why |

## Where the data comes from

- Listings: public pages of Magicbricks, Square Yards and PropertyWala, and public Telegram channels, collected politely (see `docs/sources.md`).
- Maps and places: © OpenStreetMap contributors (ODbL), and places from the Overture Maps Foundation (CDLA-Permissive-2.0; built from Meta, Microsoft and Foursquare sources). Where both list the same place, OpenStreetMap wins. Map tiles from OpenFreeMap, satellite imagery from Esri.

## Run it on your computer

You need Node 20 or newer, and [uv](https://docs.astral.sh/uv/) for the collector.

```powershell
npm --prefix web install
npm --prefix web run dev
```

Open http://localhost:5173. Without Supabase keys the app runs in **preview mode** on `web/public/sample-listings.json`, a saved sample of 3,000 real listings. Everything works except the rent trend, which needs the database's history.

Tests:

```powershell
npm --prefix web test
```

```powershell
cd collector; uv run --group dev pytest -q
```

Try the collector without writing anything (3 pages per site):

```powershell
cd collector; uv run python -m krf.run --dry-run --max-pages 3 --out sample.json
```

## Put it online (all free)

### 1. Supabase (the database)

1. Create a free project at [supabase.com](https://supabase.com). Mumbai or Singapore is closest to Kolkata.
2. In the SQL editor, run the files in `supabase/migrations/` in order:

   | File | What it adds |
   |---|---|
   | `0001_init.sql` | Listings, contacts, reports, admins, row-level security, the 5-post limit |
   | `0002_nearby.sql` | Distances to the nearest metro, railway station and hospital |
   | `0003_reviews.sql` | Area reviews, visit feedback, rent history |
   | `0004_photos.sql` | The `listing-photos` storage bucket and its rules (up to 6 photos a post) |
   | `0005_details_charges.sql` | Fuller listing details, and charges visitors report |
   | `0006_more_sources.sql` | Lets PropertyWala listings in |
   | `0007_bulk_shares.sql` | Up to 60 shared Facebook links per person, 40 an hour, for bulk paste |
   | `0008_grants.sql` | Gives the API roles access to the tables (newer Supabase projects don't do this automatically). Row-level security still applies |
   | `0009_read_only.sql` | Makes the app read-only: visitors can only read, and only the collector writes |
   | `0010_history_grant.sql` | Lets the collector save the daily rent snapshot behind the area trend charts |

3. Database > Extensions: enable `pg_cron`. Then run the commented `cron.schedule(...)` line at the end of `0001_init.sql`, which clears out expired listings weekly.
4. Optional: Authentication > Sign In / Providers, turn off **Allow new users to sign up**. The app has no sign-in, so nobody needs an account.

### 2. GitHub (collection)

In the repository's Settings > Secrets and variables > Actions, add:

| Secret | Value |
|---|---|
| `SUPABASE_URL` | The project URL |
| `SUPABASE_SERVICE_KEY` | The **service-role** key. It must never go in the web app |

Then go to Actions > *Collect listings* > Run workflow to fill the database for the first time. After that it runs every 6 hours. A full run takes about 16 minutes.

### 3. Cloudflare Pages (the website)

Workers & Pages > Create > Pages > Connect to Git, choose this repository, then:

| Setting | Value |
|---|---|
| Project name | Becomes the address, for example `kolkata-rent` gives `kolkata-rent.pages.dev` |
| Build command | `npm --prefix web ci && npm --prefix web run build` |
| Build output directory | `web/dist` |
| Environment variables | `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` (the publishable or anon key, which is meant to be public) |
| Optional | `VITE_PORTAL_PHOTOS_OFF=magicbricks` (or a comma-separated list) stops showing that site's photos. Redeploy after changing it |

Every push to `main` redeploys. No redirect rules are needed, because Pages serves `index.html` for every route of a single-page app.

### 4. Trip times (optional, free)

The app shows how long a trip from "my place" takes. That needs a routing key kept off the phone, so the `functions/` folder (a Cloudflare Pages Function, built with the site) calls [OpenRouteService](https://openrouteservice.org/) for you (its API moved to `api.heigit.org/openrouteservice` in April 2026; the function already uses the new address).

1. Make a free account at openrouteservice.org and copy an API token (about 500 matrix and 2,000 directions requests a day).
2. In the Pages project: Settings > Variables and Secrets > add a **secret** named `ORS_API_KEY`. Redeploy.
3. To try it on your computer, put `ORS_API_KEY=...` in a file named `.dev.vars` (git-ignored), run `npm --prefix web run build`, then `npx wrangler pages dev web/dist`.

Answers are cached for 30 days on Cloudflare for points rounded to about 100 m. Without the key, or when the daily limit is used up, the app shows rough estimates from the straight line and says so. Short Google Maps links (`maps.app.goo.gl`) are also opened by this function; nothing is stored. Only the map point of "my place" is sent, never a name or address.

### Sharing it

Put the `pages.dev` link in an Instagram bio, a story link sticker or a QR code. Instagram and Facebook open links in their own browser, where "Add to Home screen" doesn't work. Tell people to tap **⋮ > Open in Chrome**, then **Add to Home screen**.

## Configuration

| Where | Name | Purpose |
|---|---|---|
| Web app | `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` | Connects to the database. Without them, preview mode |
| Web app | `VITE_PORTAL_PHOTOS_OFF` | Per-site photo off-switch |
| Collector | `SUPABASE_URL`, `SUPABASE_SERVICE_KEY` | Where listings are written |
| Collector | `MAX_AGE_DAYS` in `collector/krf/run.py` (and `web/src/lib/filters.ts`) | Age cut-off, 45 days |
| Collector | `CHANNELS` in `collector/krf/sources/telegram.py` | Public Telegram channels to read |
| Scripts | `ORS_API_KEY` | Optional, for `scripts/area_commutes.py` |

## Adding a source

1. Run `python scripts/probe_sources.py` with the site's search page added. If robots.txt disallows it, or a plain request is refused (403, a challenge page or a hang), stop: it becomes a link.
2. Write `collector/krf/sources/<site>.py` with a `fetch(fetcher)` that yields `Listing`s, and register it in `sources/__init__.py`.
3. Save a search page as a test fixture (replace names and numbers first) and add a test.
4. Add the site to the `listings_source_check` constraint in a new migration, and to `Source` and `SOURCE_LABEL` in `web/src/lib/types.ts`.
5. Record the decision in `docs/sources.md`.

## Takedowns and privacy

Any site or poster can ask for a listing or photos to be removed by [opening an issue](https://github.com/mahatosourav00/kolkata-rent-finder/issues) (the About page links there). The rows are deleted and, if a portal asks, its photos are switched off or its adapter is turned off. The app keeps no tracking or analytics. Shortlists and preferences stay in the browser. "My place" stays on the phone too; to work out trip times only its coordinates (rounded to about 100 m) go to the routing service.
