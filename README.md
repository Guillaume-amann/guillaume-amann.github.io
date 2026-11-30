# guillaume-amann.github.io

Personal site and the **Inicio Financial** client-portal proof of concept.
Static HTML/CSS/JS for GitHub Pages; sign-in and client data come from Supabase.

## Pages

| Page | What it is |
|---|---|
| `index.html` | Home: intro, the three areas of work, Inicio Financial, CV, roadmap |
| `page1.html` | Finance — equity research (WAB, CSX) |
| `page2.html` | AI — synthetic control paper, World Bank deep-learning project |
| `quantum.html` | Quantum — the QAOA simulator: problem, method, results, noise, paper |
| `algo.html` | Programming — the quant library: live architecture map and modules |
| `fund.html` | Inicio Financial sign-in |
| `dashboard.html` | Client dashboard (signed in), or the demo with `?preview=1` |

## Structure

```
assets/css/site.css     design system shared by every page
assets/css/fund.css     sign-in page and dashboard
assets/css/charts.css   chart styles shared by the dashboard and the Quantum page
assets/css/quantum.css  Quantum page
assets/js/site.js       navigation, scroll reveals, CV switcher
assets/js/quantum.js    Quantum page: bands timeline, energy landscape, answers, noise chart
assets/data/            generated data for the browser: Quantum results, architecture map, demo fund (see below)
tools/build_quantum_data.py  rebuilds the Quantum data and the home-page Quantum tile
tools/build_demo_data.py     writes assets/data/demo.json (real fund NAV, benchmark, holdings) from Supabase
.github/workflows/demo-data.yml  refreshes demo.json every weekday evening
assets/js/architecture.js  Programming page: draws the architecture map from assets/data/architecture.json
assets/css/architecture.css  styles for that map
tools/build_architecture.py  scans the AlgoTrading source and writes assets/data/architecture.json
tools/architecture.json      the hand-written part of the map: labels, descriptions, which libraries get a node
.github/workflows/architecture.yml  rebuilds the map automatically (see below)
.github/workflows/supabase.yml      applies new supabase/migrations/ to the live project
assets/js/config.js     ← Supabase URL + anon key, demo switch, risk-free rate
assets/js/inicio.js     Supabase client and session helpers
assets/js/fund.js       sign-in page
assets/js/dashboard.js  dashboard: loading and rendering
assets/js/metrics.js    portfolio maths (returns, volatility, drawdown, Sharpe, monthly returns)
assets/js/charts.js     dependency-free SVG line chart with crosshair and tooltips
assets/js/sample-data.js demo data: assets/data/demo.json, else a random walk (same NAV as supabase/seed.sql)
assets/js/mini-dash.js  home-page preview card, computed from the demo data
assets/img/             web-sized copies of images, covers and icons
assets/pdf/             PDFs: CV, research papers, stock pitches (movie in assets/img/)
```

The database schema, seed and setup steps live in `supabase/` (see `supabase/README.md`).

## Run locally

ES modules need a web server (opening the files directly won't work):

```sh
python3 -m http.server 8000
# then open http://localhost:8000
```

## Deploy

Push to the `guillaume-amann.github.io` repository's default branch. GitHub Pages serves it
as-is (`.nojekyll` skips the Jekyll build).

## Updating the Quantum page

The page reads its numbers and charts from `assets/data/`, generated from the simulator's
outputs in `../scripts/Quantum/src/results` (read-only). After a new run:

```sh
python3 tools/build_quantum_data.py            # or pass another results folder
```

It needs numpy, pandas and matplotlib. `assets/pdf/Quantum.pdf` is a copy of the paper; refresh
it by hand if the paper changes.

## Demo data (public preview)

`dashboard.html?preview=1` and the home-page card show the Demo account (greeted as "Guest")
without sign-in: `assets/data/demo.json` holds the fund's NAV, the MSCI World benchmark, the
holdings and the Demo account's subscriptions, which AlgoTrading publishes to Supabase (its
*Market data* workflow, weekdays 22:30 UTC). The *Demo data* workflow
(`.github/workflows/demo-data.yml`, 23:45 UTC, or *Run workflow*) rebuilds the file with
`tools/build_demo_data.py` and commits it when it changed. Those amounts are public by design;
no other client's data is read. Without the file the preview falls back to the random walk of
`sample-data.js` with illustrative €10,000 + €5,000 subscriptions.

## Architecture map (Programming page)

The map on `algo.html` is not an image: it is drawn in the browser from
`assets/data/architecture.json`, which `tools/build_architecture.py` generates by reading the
code of the `AlgoTrading` repository (including `PortfolioOptimisation`) and the `Quantum`
repository nested inside it. Modules, languages, sizes and the links between them (`#include`, Python imports,
shell scripts that run another module, data files read from another module's folder) all come from the source.

```sh
python3 tools/build_architecture.py            # scans ./AlgoTrading, rewrites the JSON
```

**It updates itself.** `.github/workflows/architecture.yml` checks out the three source repos,
rebuilds the JSON and commits it when something changed. It runs on every push to this site,
every day at 05:17 UTC, from the Actions tab (*Run workflow*), and when a source repo pings it.

To make a push to `AlgoTrading` or `Quantum` update the page within a minute instead of the next
daily run, add this to that repo as `.github/workflows/notify-site.yml`, with a repository
secret `SITE_DISPATCH_TOKEN` (a fine-grained token with *Contents: read and write* on
`guillaume-amann.github.io`):

```yaml
name: Notify site
on: { push: { branches: [main] } }
jobs:
  ping:
    runs-on: ubuntu-latest
    steps:
      - run: >
          curl -fsS -X POST
          -H "Authorization: Bearer ${{ secrets.SITE_DISPATCH_TOKEN }}"
          -H "Accept: application/vnd.github+json"
          https://api.github.com/repos/Guillaume-amann/guillaume-amann.github.io/dispatches
          -d '{"event_type":"architecture-source-updated"}'
```

Labels and one-line descriptions live in `tools/architecture.json`; a new folder in the source
appears on the map by itself, just without a description until you add one there.

## Editing

- **Navigation and footer** are repeated in each page. If you change them, change all seven.
- **Fonts**: San Francisco on Apple devices, Inter elsewhere; Times New Roman is reserved for
  the Inicio Financial wordmark.
- **Colours** are tokens at the top of `site.css` (`--navy-900/800/700` are the brand blues).
