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
| `algo.html` | Programming — the quant library and its modules |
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
assets/data/            Quantum results for the browser (generated, see below)
tools/build_quantum_data.py  rebuilds assets/data and the home-page Quantum tile
assets/js/config.js     ← Supabase URL + anon key, demo switch, risk-free rate
assets/js/inicio.js     Supabase client and session helpers
assets/js/fund.js       sign-in page
assets/js/dashboard.js  dashboard: loading and rendering
assets/js/metrics.js    portfolio maths (returns, volatility, drawdown, Sharpe, monthly returns)
assets/js/charts.js     dependency-free SVG line chart with crosshair and tooltips
assets/js/sample-data.js demo data (same NAV as supabase/seed.sql)
assets/js/mini-dash.js  home-page preview card, computed from the demo data
assets/img/             web-sized copies of images, covers and icons
assets/pdf/             PDFs: CV, research papers, stock pitches (movie in assets/img/)
```

The database schema, seed and setup steps live in the AlgoTrading repo under `supabase/`.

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

## Editing

- **Navigation and footer** are repeated in each page. If you change them, change all seven.
- **Fonts**: San Francisco on Apple devices, Inter elsewhere; Times New Roman is reserved for
  the Inicio Financial wordmark. `fonts/` (Avenir) is no longer used and can be deleted.
- **Colours** are tokens at the top of `site.css` (`--navy-900/800/700` are the brand blues).
