# Kolkata Rent Finder

Flats, PGs and shared rooms for rent in and around Kolkata, gathered from many sites into one simple search that works on any phone. No app to download: it is a website that can be added to the home screen (a PWA).

- **Collected automatically** every 6 hours: Magicbricks (all of its about 8,000 Kolkata home rentals, and its PGs), Square Yards, PropertyWala and the Telegram channel Flats and Flatmates Kolkata. Listings first posted more than 45 days ago are left out. See [docs/sources.md](docs/sources.md) for what is collected, what is only linked, and why.
- **Added by people:** owners and tenants post rooms; anyone can add a link to a Facebook post or any listing. On Android, tap **Share** on a Facebook post and pick *Rent Finder*: the form opens already filled in.
- **Linked:** 99acres, Housing.com, OLX and Facebook search open in a new tab with the user's filters where possible.

## Layout

| Folder | What |
|---|---|
| `web/` | The app: Vite + React + TypeScript, MapLibre with OpenFreeMap tiles, PWA. Design: Hallmark, custom direction (full-screen map, floating panels, taxi-yellow accent, light and dark). |
| `collector/` | Python (stdlib only) crawlers, normaliser and Supabase writer. `uv run python -m krf.run` |
| `data/areas.json` | About 70 areas of Kolkata and around, with name aliases; shared by the collector and the app. |
| `data/places.json` | Metro and railway stations, bus stops, markets, hospitals and more from OpenStreetMap, plus the metro lines. Refreshed weekly by `scripts/fetch_places.py`. |
| `supabase/migrations/` | Database tables, row-level security, report and expiry rules. |
| `.github/workflows/` | `collect.yml` runs the collector every 6 hours; `places.yml` refreshes nearby places weekly; `test.yml` runs tests on every push. |
| `scripts/probe_sources.py` | Re-checks which sites can be collected politely. |
| `scripts/area_commutes.py` | Optional: car times from each area to Sector V, Howrah, Sealdah and other hubs (needs a free OpenRouteService key). Writes `data/commutes.json`. |

## Run it locally

```powershell
npm --prefix web install
npm --prefix web run dev
```

Without Supabase keys the app runs in **preview mode** on `web/public/sample-listings.json` (a saved sample of real listings); posting is switched off.

```powershell
cd collector; uv run --group dev pytest -q
uv run python -m krf.run --dry-run --max-pages 3 --out sample.json
```

## Put it online (all free tiers)

1. **Supabase** (supabase.com, free project, region Mumbai):
   - SQL editor: run `supabase/migrations/0001_init.sql`, then `0002_nearby.sql`, then `0003_reviews.sql` (area reviews, visit feedback, rent history), then `0004_photos.sql` (the `listing-photos` storage bucket and its rules), then `0005_details_charges.sql` (fuller listing details, and charges visitors report), then `0006_more_sources.sql` (lets PropertyWala listings in), then `0007_bulk_shares.sql` (lets one person add up to 60 links to Facebook posts, 40 an hour, for the bulk paste page at `/post/many`).
   - Database > Extensions: enable `pg_cron`, then run the commented `cron.schedule(...)` line at the end of the migration.
   - Authentication > Providers: enable **Email**; for **Google**, create an OAuth client in Google Cloud and paste its id and secret.
   - Authentication > URL configuration: set the site URL to your `pages.dev` address.
   - To moderate: Table editor > `admins` > insert your own user id (from Authentication > Users). Then open `/admin`: hidden listings and hidden area reviews (three reports hide either) wait there.
2. **GitHub:** push this repo (public, so Actions minutes are free). Settings > Secrets > Actions: add `SUPABASE_URL` and `SUPABASE_SERVICE_KEY` (the service-role key; it must never go in the web app). Run the *Collect listings* workflow once by hand.
3. **Cloudflare Pages:** connect the repo. Build command `npm --prefix web ci && npm --prefix web run build`, output directory `web/dist`. Environment variables: `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`. Optional: `VITE_PORTAL_PHOTOS_OFF=magicbricks` (or `magicbricks,squareyards`) stops showing that portal's photos, for example if it asks; redeploy after changing it. No redirect rules are needed: Pages serves `index.html` for every route of a single-page app.

## Ground rules for the collector

Polite and honest: robots.txt respected, one request every 2.5 s, a clear user-agent, no CAPTCHA solving, no proxies, no logins. Only what the portal shows publicly on its search pages: facts (no names, phones or copied descriptions; terms like "no brokerage" are read out of the description as short labels), plus links to its photos, which the app shows straight from the portal's servers with credit (never copied or stored). Every listing links back, and takedown requests are honoured: switch a portal's photos off with `VITE_PORTAL_PHOTOS_OFF`.
