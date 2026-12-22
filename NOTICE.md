# Third-party data, fonts and software

The project's own source code is under the MIT License (see `LICENSE`).
The material below comes from other publishers. It is credited here and on
the site's [Sources page](https://nepal-hazard-map.vercel.app/#/sources), built from `src/sources.js`. Each item stays under its publisher's terms. If you
reuse or redistribute it, check those terms yourself; nothing here grants
rights the publishers have not granted.

## Official hazard data (copied daily into `public/data/`)

| Data | Publisher | Copied from |
|---|---|---|
| River levels, rainfall | Department of Hydrology and Meteorology (DHM), Government of Nepal, hydrology.gov.np | BIPAD public API |
| Earthquakes since 22 August 2025 that NEMRC's feed does not have | U.S. Geological Survey (public domain), earthquake.usgs.gov | USGS earthquake catalogue API |
| Earthquakes | National Earthquake Monitoring and Research Center (NEMRC), Government of Nepal, seismonepal.gov.np | BIPAD public API |
| Flood and GLOF incident reports, districts, local levels | BIPAD portal, National Disaster Risk Reduction and Management Authority (NDRRMA), bipadportal.gov.np | BIPAD public API |

Rights in the Nepali data remain with the Government of Nepal agencies above. The
copies are kept so the site works offline-first and shows how old each
reading is. They are not an official record. For alerts, follow DHM, NEMRC,
the Nepal Government and local authorities.

District names follow the Constitution of Nepal, Schedule 4.

## Terrain and rivers (baked into `public/terrain/`)

- **Elevation:** AWS Terrain Tiles (Terrarium format), originally produced by
  Mapzen and hosted by the AWS Open Data programme. They combine SRTM, GMTED2010,
  ETOPO1 and other public sources. Attribution requirements are listed at
  <https://github.com/tilezen/joerd/blob/master/docs/attribution.md>.
- **Colour of the land:** the Sentinel-2 yearly picture of 2021 from ESA WorldCover
  (CC BY 4.0), toned and combined with our own shading. © ESA WorldCover project /
  Contains modified Copernicus Sentinel data (2021) processed by the ESA WorldCover
  consortium. <https://esa-worldcover.org/en>
- **River flow directions:** HydroSHEDS 15″ (Lehner, B., Verdin, K., Jarvis, A.
  (2008), *New global hydrography derived from spaceborne elevation data*,
  Eos 89(10): 93–94). Notice required by its
  [licence](https://data.hydrosheds.org/file/technical-documentation/HydroSHEDS_TechDoc_v1_4.pdf):

  > Nepal Hazard Map incorporates data from the HydroSHEDS version 1 database which is © World Wildlife Fund, Inc. (2006-2022) and has been used herein under license. WWF has not evaluated the data as altered and incorporated within Nepal Hazard Map, and therefore gives no warranty regarding its accuracy, completeness, currency or suitability for any particular purpose. Portions of the HydroSHEDS v1 database incorporate data which are the intellectual property rights of © USGS (2006-2008), NASA (2000-2005), ESRI (1992-1998), CIAT (2004-2006), UNEP-WCMC (1993), WWF (2004), Commonwealth of Australia (2007), and Her Royal Majesty and the British Crown and are used under license. The HydroSHEDS v1 database and more information are available at https://www.hydrosheds.org.
- **Country outline:** Survey Department, Government of Nepal, through
  [Open Data Nepal](https://opendatanepal.com/dataset/new-political-and-administrative-boundaries-shapefile-of-nepal)
  (CC BY-SA 4.0). The local units were joined, moved to WGS 84 and simplified, so
  `scripts/data/nepal-outline-2020.json` and `public/terrain/border.json` are also
  CC BY-SA 4.0. It is Nepal's official map of 2020, with Limpiyadhura, Kalapani and
  Lipulekh.

## Glacial lakes (`scripts/data/`, `src/lakes.js`)

- The list of 47 potentially dangerous glacial lakes: ICIMOD (2020),
  *Inventory of glacial lakes and identification of potentially dangerous glacial
  lakes in the Koshi, Gandaki, and Karnali river basins of Nepal, the Tibet
  Autonomous Region of China, and India*, Table 5.6. <https://doi.org/10.53055/ICIMOD.773>
- Surveyed volumes of Tsho Rolpa, Imja Tsho and Thulagi: ICIMOD (2011),
  *Glacial lakes and glacial lake outburst floods in Nepal*, Table 7.1.
  <https://doi.org/10.53055/ICIMOD.543>
- Lake water areas: measured on Copernicus Sentinel-2 imagery (ESA), read
  through the Element 84 Earth Search STAC catalogue. Contains modified
  Copernicus Sentinel data 2023–2025.
- Volume estimate from area: Huggel, C., Kääb, A., Haeberli, W., Teysseire, P.,
  Paul, F. (2002), Canadian Geotechnical Journal 39: 316–330.

## Scenario methods (formulas, no data copied)

Evans (1986) and Huggel et al. (2002) peak flow; Manning's equation; Atkinson &
Wald (2007) intensity; Wells & Coppersmith (1994) rupture length. Links to
each paper are on the Sources page.

## Fonts

- **Mona Sans** by GitHub, SIL Open Font License 1.1. Cut down to the characters
  used here and renamed “Hazard Sans”, because “Mona” is a reserved font name.
- **Anek Devanagari** by Ek Type, SIL Open Font License 1.1.
  Both licences: `public/fonts/OFL.txt`.
  The file in `public/fonts/` is a subset made by `scripts/subset-font.sh`.

## Software libraries

Installed from npm and crates.io under their own licences. The main ones are
three.js (MIT), Vite (MIT), Vitest (MIT), sharp (Apache-2.0), geotiff (MIT),
proj4 (MIT), pngjs (MIT) and the Rust
crate libm (MIT). See `package-lock.json` and `wasm/Cargo.lock` for
the full list.
