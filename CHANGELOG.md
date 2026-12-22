# Changelog

## Unreleased

- **Sources page:** every publisher, paper, licence and tool, with links, and
  who uses this data. Adds the notice the HydroSHEDS licence asks for and
  corrects the title of the ICIMOD (2020) report.
- **Live river levels and rain:** when the daily copy is over an hour old, the
  browser reads newer readings straight from BIPAD.
- **Earthquakes since August 2025:** NEMRC's feed stopped on 22 August 2025, so
  later ones come from the USGS, marked as such.
- **New design:** the map fills the screen on every page, and everything else
  floats on it: one panel, one row of navigation, and a tab bar on phones. New
  typefaces for English and Nepali.
- **Nepal's official map of 2020**, from the Survey Department, with Limpiyadhura,
  Kalapani and Lipulekh. Flood paths end at this border too.
- **New map:** satellite colour of 2021 (Sentinel-2) with soft shadows baked
  from the elevation model, Nepal lit and its neighbours dimmed, smooth rivers,
  named peaks, and close-up terrain that matches the overview, without seams.
- **The map and the lists work together:** the layer switches show the current
  reading, and picking a row flies the map to that place.
- **Lake burst:** the water is blue. The camera keeps the earliest and the latest
  front in view, and ends on the whole flooded path.
- **Smooth page changes:** the panel, the menu and the map glide to their new
  places, and layers fade in and out.
- **Following a river:** it can be tapped anywhere along its line, and only there;
  empty land no longer starts a trace. A mouse shows a hand over rivers.
- **"All of Nepal" button:** appears once the map is zoomed or moved, on every page,
  and returns to the full view.
- English and Nepali use the same text sizes, line heights and layout.
- **New scenario animations:** a section under the map shows the river bed, the
  places reached and the time (drag it to move through the flood). An earthquake
  shows how shaking fades with distance and which cities the wave has passed.
- The map page opens with the answer: whether any river gauge is at warning level.
- Fixed: gauge bars compared level with warning level as a ratio, so gauges that
  report height above sea level looked almost full. They now show the metres left.
- Fixed: the map turned white when a phone took back its graphics memory.
- Fixed: the printed data report left out the gauges in closed basins.
- Fixed: gauges with no published warning level were counted as "below warning".
- Fixed: after a failed download, a river trace, a lake burst or "Load older"
  stayed on "Loading…" and could not be tried again.
- Fixed: map dots and shaking colours did not match the key; "Link copied" was
  shown as a label for the date of the data copy; "1 gauges".
- Fixed: "Flood reports" also holds earthquake damage reports, so it is now called
  "Incident reports".
- Fixed: accessibility of the search box, the data-age list and table headers.

## 1.0.0 (2026-11-23)

The first complete release.

### What the site does
- **Latest official data, copied every morning:** river levels and rainfall
  (DHM), earthquakes (NEMRC) and flood and GLOF reports (BIPAD). Each dataset
  shows how old it is, and a failed copy keeps the previous one and says so.
- **3D relief map of Nepal:** rivers, place names, search by district, local
  level, river station or lake, and sharp close-up terrain when zoomed in.
- **Trace any river downstream to the Nepal border:** tap a river, a gauge or
  any spot on the land.
- **What if a glacial lake bursts?** All 47 potentially dangerous glacial
  lakes that would flood Nepal (ICIMOD 2020), each with a volume range. The
  flood is routed to the Nepal border with arrival times, peak flow and depth
  as ranges.
- **What if a big earthquake hits?** Likely shaking for all 77 districts, as
  a band.
- **Share links** that reopen the exact scenario, and **printed reports** on two
  A4 pages with a north-up map, key figures and an arrival-time chart.
- **English and Nepali** throughout, district names as in the Constitution.

### Quality
- Works on any phone: tested at 360 px, with touch, with Safari's
  fingerprinting protection, without WebGL, and with failed downloads.
- Scenario maths in Rust → WebAssembly, kept identical to the JavaScript
  reference by tests.
- Accessibility checked (names, labels, contrast, tap targets, headings) in
  both languages.
- Strict Content Security Policy and security headers; installable.
- CI on every pull request: unit tests, WebAssembly build, browser checks.

Not an official warning. For alerts, follow DHM, NEMRC, the Nepal Government
and local authorities.
