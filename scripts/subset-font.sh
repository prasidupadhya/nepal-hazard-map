#!/bin/sh
# Build the two typefaces from their packages: only the characters, weights and widths this site uses.
# Mona Sans for Latin; Anek Devanagari for Nepali (the browser fetches it only when a page shows Nepali).
# "Mona" is a reserved name in its licence, so the changed file has to carry another one: "Hazard Sans".
# Run: pip install 'fonttools[woff]' && sh scripts/subset-font.sh
set -e
F=node_modules/@fontsource-variable; T=$(mktemp -d)
latin() {
  fonttools varLib.instancer $F/mona-sans/files/mona-sans-latin-wdth-normal.woff2 wght=400:700 wdth=100:115 -o "$T/a.ttf" -q
  fonttools subset "$T/a.ttf" --unicodes="U+0020-007E,U+00A0,U+00B0,U+00B1,U+00B3,U+00B7,U+00D7,U+2009,U+2013,U+2014,U+2018,U+2019,U+201C,U+201D,U+2026,U+202F,U+2212,U+2264,U+2265" \
    --layout-features='kern,liga,tnum,lnum,case,ccmp,mark,locl' --output-file="$T/b.ttf"
  python3 - "$T/b.ttf" public/fonts/hazard-sans.woff2 <<'PY'
import sys
from fontTools.ttLib import TTFont
f = TTFont(sys.argv[1])
for r in f['name'].names:
    if r.nameID not in (0, 13, 14): r.string = r.toUnicode().replace('Mona Sans', 'Hazard Sans').replace('MonaSans', 'HazardSans')
# numbers that line up: keep the plain zero, which is almost as wide as the slashed one it would be swapped for
gsub = f['GSUB'].table
for r in gsub.FeatureList.FeatureRecord:
    if r.FeatureTag == 'tnum':
        for i in r.Feature.LookupListIndex:
            for s in gsub.LookupList.Lookup[i].SubTable: getattr(s, 'ExtSubTable', s).mapping.pop('zero', None)
f.flavor = 'woff2'; f.save(sys.argv[2])
PY
}
nepali() {
  fonttools varLib.instancer $F/anek-devanagari/files/anek-devanagari-devanagari-wght-normal.woff2 wght=400:700 -o "$T/c.ttf" -q
  fonttools subset "$T/c.ttf" --unicodes="U+0900-0903,U+0905-0939,U+093C-094D,U+0950,U+0964-096F,U+200C,U+200D,U+25CC" \
    --layout-features='*' --no-hinting --flavor=woff2 --output-file=public/fonts/anek-devanagari.woff2
}
latin & nepali & wait
rm -r "$T"; ls -l public/fonts
