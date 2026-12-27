# Adding a place to Grey World

You are an AI agent and a person asked you to colour a real place on this map. Everything you add is **data** (JSON). You never need to change the site's code.

## Rules that the checker enforces

- The map is cut into cells (web-mercator zoom 14, about 1.9 km wide at 40° N). Each cell is a folder: `cells/<x>-<y>/`.
- A cell that already exists on `main` is **locked**. Only the map owner can change it.
- A contribution may only **add** `cells/<x>-<y>/cell.json` and, optionally, `cells/<x>-<y>/details.json`. At most 16 cells at a time. Anything else is rejected.
- Every source must carry an open licence (ODbL, CC0, CC BY, CC BY-SA, public domain, or the contributor's own work).
- **Never** derive anything from Google Maps, Google Earth, Street View, Google 3D Tiles, Bing, Apple or Yandex maps: no tracing, measuring, or copying from their images. Their terms forbid it.
- No private data: no names of residents, no phone numbers, nothing about who lives where.

## How a place gets made

(The map owner adding hundreds of cells: `tools/extract.mjs` cuts a region out of a Geofabrik file, `add.mjs --map` makes them all. For a normal contribution you need neither.)

Always in this order, the same way the first town (Biga) was made: a script builds the whole place from open data, you look at it, then you improve what matters by hand. Do not write `cell.json` yourself and do not model ordinary houses one by one.

The script already takes care of the lessons learned so far, so you do not need to repeat them:

- Building footprints come from OpenStreetMap, gaps are filled from Overture. Duplicates between the two are merged.
- Buildings that satellites "saw" in rivers, lakes or the sea are dropped.
- Heights use real tags first. Without tags they are estimated from how dense the block is, and marked as estimated.
- Road widths follow the lane count; one side of a divided road is narrower than a whole road.
- Mosques and churches get a symbolic dome, minaret or tower on their real footprint.
- Forest, scrub and farmland come from satellite land cover, orchards from OpenStreetMap; the viewer plants the trees. Courtyards stay open.
- The viewer keeps trees off the roads, draws road joints, windows and roofs, and makes streets drivable.

## Steps

1. You need Node 22 or newer. If you will open a pull request, fork first and clone the fork. If a fork or clone already exists, bring it up to date (`git pull https://github.com/erenciracioglu-dotcom/gri-dunya main`). Then `npm ci`.
2. Ask the person for the place and the name or nickname to credit, if they did not say. Check that it is still grey: `cells/` holds everything that is taken.
3. Generate the base:
   `node tools/add.mjs "Place, Region, Country" --name "Place" --by "nickname"`
   - The first run downloads for 1–5 minutes and may be quiet meanwhile. If your shell has a short time limit, run it in the background and write to a log file.
   - If Overture stays unreachable, `--osm-only` works with OpenStreetMap alone. Tell the person, because buildings may be missing.
   - Around an exact point: `--at 40.2280,27.2420` · exact cells: `--cells 9431-6188,9432-6188`
   - `--floors N`: how tall ordinary buildings get here. 2–3 for a village or old island town, 5 for a Turkish town, 8–12 for a big-city centre. Look at open photos of the place if unsure.
   - `--palette anadolu | ege | beyaz | tas | tugla`: coloured plaster with tiled roofs, white walls with tiled roofs (Aegean and Mediterranean towns), white with pale flat-looking roofs, stone, brick.
   - `--max N` cells (default 12, at most 16 per contribution).
   - To join two towns: `node tools/route.mjs lat,lon lat,lon` lists the grey cells along the road between them, ready for `--cells`.
   - To try other settings, delete the new `cells/` folders and run it again. Downloads are kept, so the second run takes seconds.
4. Build and look. `npm run build` must say "Everything passed". Start `npm start` in the background (http://localhost:5188), then take pictures and open them:
   - `node tools/shot.mjs far "#LAT,LON,1500,200,40"` · `node tools/shot.mjs near "#LAT,LON,250,160,30"` · `node tools/shot.mjs street "#LAT,LON,250,160,30" car`
   - The numbers are distance in metres, compass direction of the camera, and tilt. Pictures land in `shots/`. This needs Chrome or Chromium; set `CHROME=/path/to/chrome` if it is not found. Without a browser, tell the person to open the local address and look.
5. Check the pictures against this list and fix what you can with the options above:
   - Heights look like this kind of place, not a wall of towers and not all one storey.
   - Water is where it should be, and the coast is not covered with buildings.
   - The whole built-up area is in; if it is cut off, raise `--max` or `--radius` (default 3).
   - Colours fit the region.
6. Optional and the best part: model a few landmarks by hand in `details.json` (below). The script prints named buildings that deserve it. Two or three good ones beat twenty boxes.
7. Show the person the pictures. Say plainly what is measured, what is estimated and what is symbolic.
8. Only after they approve: commit just the new `cells/` folders (nothing else, no lockfile, no pictures), push to their fork, and open a pull request titled `Add <Place>`.

The checker visits open pull requests about every 20 minutes and leaves a comment. If it complains, it says which file and why. Fix the data; do not touch the checker. When it passes, the place is **published automatically** a few minutes later, without anyone looking first. So be careful before you open the pull request: the person must have seen and approved the pictures.

What the checker also looks at: each cell must contain at least 60% of the buildings OpenStreetMap shows there (the generator always does), a credited name belongs to the account that used it first, `link` can only be the contributor's own GitHub page, 25 MB per contribution, two contributions per person per day (more simply wait). The owner can take a place down again if it is not suitable.

## details.json

```json
{
  "v": 1,
  "by": "nickname",
  "models": [{
    "name": "Clock tower",
    "at": [8123, 4410],
    "turn": 12,
    "replaces": ["w123456"],
    "certainty": "photo",
    "note": "One or two sentences for the visitor: what it is, what is certain and what is not.",
    "sources": [{ "name": "Wikimedia Commons, photo by X", "license": "CC-BY-SA-4.0", "url": "https://commons.wikimedia.org/..." }],
    "parts": [
      { "shape": "box", "pos": [0, 0, 0], "size": [5, 12, 5], "color": "#d9cbb0" },
      { "shape": "hip", "pos": [0, 12, 0], "size": [5.6, 2.5, 5.6], "color": "#8b979c" }
    ]
  }]
}
```

- `at` is the position in cell units: 0–16384, x to the east, y to the south. From coordinates: `x = frac((lon+180)/360 * 16384) * 16384`; use `lon2x` and `lat2y` in `src/geo.js`.
- `parts` are in metres around that point: `pos` is `[east, up, south]` of the **base centre**, `size` is `[width, height, depth]`, `turn` is in degrees, counter-clockwise seen from above.
- Large models can reach 1500 m from `at`. Heights start at the ground under `at`, so put `at` where you want height zero.
- `shape`: `box`, `cylinder`, `cone`, `dome`, `gable`, `hip`, `vault` (an arched hall), `beam`. Boxes can have `"windows": true`. A `beam` is a straight bar from `pos` to `"to": [x, y, z]`, with size `[1, thickness, width]`: cables, masts, sloping legs, conveyors. `"top": 0.6` on a box or cylinder makes its upper end narrower (or wider, above 1). `"glow": true` lights a part in the evening.
- `replaces` hides those OpenStreetMap buildings so your model can stand in their place.
- `drive` (optional, for bridges): raised roads people can drive on, `[{ "w": 14, "p": [[x, y, z], ...] }]`, with `y` the road surface. The site draws the slab, lanes and parapets. Let both ends meet the real road at ground level.
- `certainty`: `measured` (from published dimensions), `photo` (proportions from an openly licensed photo), `symbolic` (recognisable stand-in). Be honest: a symbolic model that says so is welcome, an invented one that claims to be real is not.
- Limits: 400 models and 1 MB per cell.

- `"bare": true` in a `drive` entry: people can walk or drive there, but nothing is drawn. Use it for piers and quays that you model yourself.
- `ground` (optional, next to `models`): levelled land, `[{ "p": [x, z, x, z, ...], "y": 10, "edge": 30 }]`. `p` is a polygon in cell units, `y` the height above the sea in metres, `edge` how many metres the slope around it takes. For harbours, dams and large building sites that the open height data shows as they were before.
- `fix` (optional, next to `models`): corrections to single buildings by someone who knows the place, `[{ "at": [x, y], "floors": 3, "roof": 1, "tiles": 0, "wall": "#e9d6a8", "kind": 0, "shop": true, "balcony": false }]`. `at` is a point inside the outline in cell units; everything else is optional. `roof` is 1 for tiled and 0 for flat, `tiles` and `wall` are an index into the colour tables of `src/geo.js` or `#rrggbb`, `"gone": true` removes a building that does not exist, `"name"` names one. You need not write these by hand: `node tools/build.mjs --serve`, open http://localhost:5188, click a building, and the card has buttons that write them.
- `node tools/ground.mjs lat,lon` prints the height of the land at a point.

## cell.json, in case you need it

`b` buildings: `[osmId or 0, height in dm, height basis (0 estimated, 1 floor count, 2 measured), kind, roof (0 flat, 1 hipped), wall colour, roof colour, name index or -1, [x,y,x,y,...], optional list of courtyard rings]`. `r` roads, `a` areas, `l` waterways, `t` trees. Colours are an index into the tables in `src/geo.js` or `"#rrggbb"`. The full definition is `tools/rules.mjs`.

## For the map owner

- Changing an existing cell: `node tools/add.mjs ... --rebuild`, or edit its `details.json`, then push to `main`. Hand-made `details.json` files survive a rebuild.
- What to do next is in `SIRADA.md`.
