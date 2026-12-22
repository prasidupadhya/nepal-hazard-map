# Nepal Flood, Glacial Lake & Earthquake Map

[![CI](https://github.com/prasidupadhya/nepal-hazard-map/actions/workflows/ci.yml/badge.svg)](https://github.com/prasidupadhya/nepal-hazard-map/actions/workflows/ci.yml)
[![Daily data copy](https://github.com/prasidupadhya/nepal-hazard-map/actions/workflows/daily.yml/badge.svg)](https://github.com/prasidupadhya/nepal-hazard-map/actions/workflows/daily.yml)
[![License: MIT](https://img.shields.io/badge/license-MIT-0a6787.svg)](LICENSE)

**[nepal-hazard-map.vercel.app](https://nepal-hazard-map.vercel.app)** · English and नेपाली

A free website that shows today's official river levels, rainfall, earthquakes
and incident reports for Nepal on a 3D map, and lets anyone try "what if"
scenarios for glacial lake outburst floods and earthquakes. It is fast on cheap
phones, works in both languages, and prints a clean report.

> [!IMPORTANT]
> **This is not an official warning.** For alerts, follow DHM, NEMRC, the
> Nepal Government and local authorities. In an emergency call Police 100,
> Fire 101 or Ambulance 102.

![Nepal in full colour on a dark map, with its rivers, and a panel showing the latest readings](docs/img/map.jpg)

## What it does

- **Latest data** from DHM, NEMRC, the BIPAD portal and the USGS, copied every
  morning. If the copy is over an hour old, your browser then reads newer river
  levels and rain straight from BIPAD. Every dataset shows how old it is, and a
  failed copy keeps the previous one and says so.
- **3D map** (three.js) of the whole country, in satellite colour with real
  shadows from the elevation model: rivers, peaks, place names,
  search by district, local level, river station or lake, and sharp close-up
  terrain when you zoom in.
- **Trace any river downstream** to the Nepal border: tap a river, a gauge or
  anywhere on the land. A section under the map shows how far it falls.
- **Every reading on the map:** pick a river gauge, rain station, earthquake or
  report from a list and the map flies to it.
- **What if a glacial lake bursts?** All 47 potentially dangerous glacial lakes
  that would flood Nepal (ICIMOD 2020), each with a volume range. The flood is
  routed down the river to the Nepal border with arrival times, peak flow and
  water depth as ranges. The map keeps the earliest and the latest water in view,
  then shows the whole path. The river section under it is the timeline: drag it.
- **What if a big earthquake hits?** Choose the epicentre, magnitude and fault
  direction; see the likely shaking band for all 77 districts, and how the
  shaking fades with distance from the fault.
- **Share a scenario:** the link holds the lake and volume, or the epicentre,
  magnitude and fault direction, so whoever opens it sees the same result.
- **Printable reports:** a north-up map with scale and legend, key figures, an
  arrival-time chart, and the full table, on two A4 pages.
- **Every source credited:** the [Sources page](https://nepal-hazard-map.vercel.app/#/sources)
  links each publisher, paper and licence.
- **Installs like an app:** add it to the home screen from the browser menu.
- **Works on every phone:** no WebGL? The data and scenarios still work and
  the map says why. Data can't load? A clear message and a retry button.
- **Rust → WebAssembly** scenario engine, kept identical to the JavaScript
  reference by tests.

| Lake burst | Earthquake |
|---|---|
| ![A flood path from Tsho Rolpa to the Nepal border](docs/img/glof.jpg) | ![Likely shaking from a magnitude 7.8 earthquake](docs/img/quake.jpg) |

![Latest data: river gauges by basin, next to the map that shows them](docs/img/data.jpg)

**On a phone, in both languages**

<p><img src="docs/img/phone.jpg" width="32%" alt="A lake burst on a phone, in English"> <img src="docs/img/phone-ne.jpg" width="32%" alt="Latest data on a phone, in Nepali"></p>

**Printed reports** (page 1 of 2; click for full size)

<p><a href="docs/img/print-glof.jpg"><img src="docs/img/print-glof.jpg" width="49%" alt="Printed lake burst report: key figures and a north-up map of the flood path to the Nepal border"></a> <a href="docs/img/print-quake.jpg"><img src="docs/img/print-quake.jpg" width="49%" alt="Printed earthquake report: key figures, a shaking map and districts grouped by likely shaking"></a></p>

## Where the data comes from

| What | Source | How |
|---|---|---|
| River levels, rainfall | DHM (dhm.gov.np) | BIPAD public API, copied daily, then read live |
| Earthquakes | NEMRC (seismonepal.gov.np) | BIPAD public API, copied daily |
| Earthquakes missing from NEMRC's feed, which stopped on 22 Aug 2025 | USGS (earthquake.usgs.gov) | USGS API, copied daily |
| Flood, GLOF and earthquake damage reports | BIPAD (bipadportal.gov.np) | copied daily, archived by month |
| Districts | Constitution of Nepal, Schedule 4 | `src/districts.js` |
| Terrain | AWS Terrain Tiles (SRTM and others) | baked once by `scripts/bake-terrain.js`; the light and shadow by `scripts/bake-relief.js` |
| Outline of Nepal | Survey Department, official map of 2020 (Open Data Nepal) | `scripts/build-border.py`, then `scripts/bake-border.js` |
| Land colour | ESA WorldCover, Sentinel-2 picture of 2021 | baked once by `scripts/bake-relief.js` |
| River flow directions | HydroSHEDS 15″ (Lehner, Verdin & Jarvis 2008) | `scripts/bake-terrain.js`, `scripts/bake-rivers.js` |
| Glacial lakes | ICIMOD (2020), Table 5.6 | `scripts/data/pdgl-icimod-2020.json` → `scripts/build-lakes.js` |
| Lake volumes | ICIMOD (2011) surveys for 3 lakes; others from Sentinel-2 water area with Huggel et al. (2002) | `scripts/lake-areas.js` → `src/lakes.js` |

The methods are on the site's About page, and every assumption is listed next to
each scenario result. Sources are kept in one list, `src/sources.js`. Third-party terms are in [NOTICE.md](NOTICE.md).

## Run it yourself

You need Node.js 20 or newer.

```bash
git clone https://github.com/prasidupadhya/nepal-hazard-map.git
cd nepal-hazard-map
npm ci
npm run dev
```

Other commands:

| Command | What it does |
|---|---|
| `npm test` | Unit tests: data parsers, districts, scenario maths, WebAssembly = JavaScript |
| `npm run build` | Static site in `dist/` |
| `npm run fetch` | Copy the official data now (needs internet) |
| `npm run wasm` | Rebuild the Rust → WebAssembly engine (needs Rust with `wasm32-unknown-unknown`) |
| `node e2e/check.mjs <url> [part …]` | Browser checks in both languages, phone and desktop (needs Playwright); the parts can run side by side |
| `node bench/perf.mjs` | Mid-range phone benchmark; results in [bench/RESULTS.md](bench/RESULTS.md) |

The site is fully static, so any static host works. The live site is on
Vercel; `vercel.json` sets the security headers (a strict Content Security
Policy) and caching, and the local test server applies the same headers. A GitHub Action (`.github/workflows/daily.yml`) copies the data every
morning at 06:02 Nepal time, checks it and commits it, which triggers a redeploy.

## How it is put together

```
src/            the site: views, i18n, map (three.js), scenario maths
wasm/           the same scenario maths in Rust, compiled to WebAssembly
scripts/        data copy, terrain/river baking, lake list and areas
public/         data copies, baked terrain, fonts, the .wasm file
test/  e2e/     unit tests and browser checks
bench/          phone performance benchmarks and results
```

## Contributing

Corrections to data and translations are as welcome as code. Please read
[CONTRIBUTING.md](CONTRIBUTING.md) first. Every change goes through a pull
request that is reviewed before it is merged into `main`. Report security
problems privately (see [SECURITY.md](SECURITY.md)).

## License

The code is under the [MIT License](LICENSE). Data, terrain, lake data and
fonts from other publishers keep their own terms: see [NOTICE.md](NOTICE.md).
