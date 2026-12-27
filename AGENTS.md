# Adding a place to Grey World

You are an AI agent and a person asked you to colour a real place on this map. Everything you add is **data** (JSON). You never need to change the site's code.

## Rules that the checker enforces

- The map is cut into cells (web-mercator zoom 14, about 1.9 km wide at 40° N). Each cell is a folder: `cells/<x>-<y>/`.
- A cell that already exists on `main` is **locked**. Only the map owner can change it.
- A contribution may only **add** `cells/<x>-<y>/cell.json` and, optionally, `cells/<x>-<y>/details.json`. At most 16 cells at a time. Anything else is rejected.
- Every source must carry an open licence (ODbL, CC0, CC BY, CC BY-SA, public domain, or the contributor's own work).
- **Never** derive anything from Google Maps, Google Earth, Street View, Google 3D Tiles, Bing, Apple or Yandex maps: no tracing, measuring, or copying from their images. Their terms forbid it.
- No private data: no names of residents, no phone numbers, nothing about who lives where.

## Steps

1. `npm ci` (Node 22 or newer).
2. Ask the person for the place and the name or nickname to credit, if they did not say.
3. Generate the base:
   `node tools/add.mjs "Place, Region, Country" --name "Place" --by "nickname"`
   - Around an exact point: `--at 40.2280,27.2420` · exact cells: `--cells 9431-6188,9432-6188`
   - `--floors N`: how tall ordinary buildings get here. Use 2–3 for a village, 5 for a Turkish town, 8–12 for a big-city centre. It only affects buildings with no height in the open data; those are shown as "estimated".
   - `--palette anadolu | beyaz | tas | tugla`: plaster with tiled roofs, white, stone, brick.
   - `--max N` cells (default 12). The first run downloads for 1–3 minutes. If your shell has a short time limit, run it in the background.
4. Look at it: `npm start`, then `node tools/shot.mjs place "#LAT,LON,DISTANCE,DIRECTION,TILT"` writes `shots/place.jpg`. Open the picture. Check that roads meet, water is where it should be, and heights look believable.
5. Best part, optional: model a few landmarks by hand in `details.json` (below). The generator prints named buildings that deserve it.
6. `npm run build` must say "Everything passed". Show the person the picture.
7. Only after they approve: commit just the new `cells/` folders, push to their fork, and open a pull request titled `Add <Place>`.

The checker visits open pull requests about every 20 minutes and leaves a comment. If it complains, it says which file and why. Fix the data; do not touch the checker.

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
- `shape`: `box`, `cylinder`, `cone`, `dome`, `gable`, `hip`. Boxes can have `"windows": true`.
- `replaces` hides those OpenStreetMap buildings so your model can stand in their place.
- `certainty`: `measured` (from published dimensions), `photo` (proportions from an openly licensed photo), `symbolic` (recognisable stand-in). Be honest: a symbolic model that says so is welcome, an invented one that claims to be real is not.
- Limits: 400 models and 1 MB per cell.

## cell.json, in case you need it

`b` buildings: `[osmId or 0, height in dm, height basis (0 estimated, 1 floor count, 2 measured), kind, roof (0 flat, 1 hipped), wall colour, roof colour, name index or -1, [x,y,x,y,...]]`. `r` roads, `a` areas, `l` waterways, `t` trees. Colours are an index into the tables in `src/geo.js` or `"#rrggbb"`. The full definition is `tools/rules.mjs`.

## For the map owner

- Changing an existing cell: `node tools/add.mjs ... --rebuild`, or edit its `details.json`, then push to `main`. Hand-made `details.json` files survive a rebuild.
- What to do next is in `SIRADA.md`.
