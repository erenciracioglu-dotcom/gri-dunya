# Grey World · Gri Dünya

**[Open the map](https://erenciracioglu-dotcom.github.io/gri-dunya/)**

![Çanakkale, one of the first coloured towns](docs/canakkale.jpg)

The first coloured area is the south of the Marmara Sea in Türkiye, from Keşan and the Gallipoli peninsula to İznik: about 879,000 buildings in 30 places, Bursa, Çanakkale, Bandırma and Yalova among them, and the roads between them. The 1915 Çanakkale Bridge is modelled by hand, and you can drive across it. Most building heights are estimates; click a building to see which.

![The south of the Marmara Sea from above](docs/bolge.jpg)

![The 1915 Çanakkale Bridge](docs/kopru.jpg)

A real 3D map of the whole world that starts out grey. Pick a town, a neighbourhood or a village, let your own AI agent colour it in from open data, and your name stays on it.

- **Grey everywhere:** buildings, roads, water and terrain load live from OpenStreetMap and open elevation tiles. You can land anywhere on Earth.
- **Coloured where someone cared:** real footprints with colours, roofs, forests, orchards, parks and hand-made landmarks. Click a building to see whether its height is measured or estimated.
- **Four ways to move:** map, free flight, walking, and a car you can drive through the streets. Water stops you, bridges carry you.
- **Coloured cells are locked.** New places are welcome from anyone; existing ones can only be changed by the map owner.

## Add your place

The short way: give your agent this repository's address and say you want to add a place. Everything it needs is in [AGENTS.md](AGENTS.md).

Or paste this into Claude Code, Codex or any coding agent:

> I want to add a place to Grey World. Fork and clone https://github.com/erenciracioglu-dotcom/gri-dunya, then read AGENTS.md and follow it. Place: [name, region, country]. Credit me as: [name or nickname]. Show me the result first; open the pull request once I approve.

A nickname is enough. Note that your GitHub account is visible on the pull request, so use one you are comfortable with. The Git history is the public record of who added what and when.

## How the lock works

Open pull requests are checked about every 20 minutes by `main`'s own copy of `tools/guard.mjs`. It accepts new files under `cells/` only, never for a cell that already exists, and only as validated data: contributed files cannot contain code. It also compares every cell with OpenStreetMap, so an empty or made-up cell cannot take a place. What passes is published automatically, and the owner is notified and can take it down.

## Türkçe

Bütün dünyanın gerçek 3B haritası, ama gri başlıyor. Bir şehri, mahalleyi ya da köyü seçersin; kendi yapay zekâ ajanın açık verilerden renklendirir, altına adın ya da takma adın yazılır. Renklenmiş yerler kilitlidir, yeni yer eklemek herkese açıktır. Katkı metni sitede "Bir yer renklendir" düğmesinde.

## Run it

`npm ci`, then `npm start` and open http://localhost:5188. On Windows, double-click `Gri Dunya.bat`. `npm test` runs the lock's tests.

## Licences

- **Map data** (`cells/`): [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). © OpenStreetMap contributors, Overture Maps Foundation. Hand-made models carry their own sources inside the file.
- **Waves** (`src/waves.js`): from water.js by Eren Çıracıoğlu, MIT.
- **Code and design:** [CC BY-NC-SA 4.0](https://creativecommons.org/licenses/by-nc-sa/4.0/).
- Forest, scrub and field areas inside `cells/`: © [ESA WorldCover](https://esa-worldcover.org) project 2020, contains modified Copernicus Sentinel data (2020) processed by the ESA WorldCover consortium, [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/), taken from Overture and simplified.
- Terrain: [Terrain Tiles](https://github.com/tilezen/joerd/blob/master/docs/attribution.md). Grey tiles: [OpenFreeMap](https://openfreemap.org), © OpenMapTiles. Font: Archivo (OFL).

Built by Eren with Claude.
