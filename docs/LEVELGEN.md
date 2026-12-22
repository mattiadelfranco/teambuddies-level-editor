# Level generator

`tools/tb_levelgen.py` makes new levels in the style of the game's own, as `.tbmap` files for the editor and the PC
port. It needs the disc's files (`tools/setup.py`) and numpy; nothing of the game is kept in this repository.

```
python3 tools/tb_levelgen.py --world snow --out snow.tbmap --preview snow.png
python3 tools/tb_levelgen.py --world desert --goal domination --seed 7 --out dunes.tbmap
python3 tools/tb_levelgen.py --world farm --save-plan plan.json --out farm.tbmap
python3 tools/tb_levelgen.py --plan plan.json --out mine.tbmap
```

A level takes 5 to 20 seconds. The same options and seed give the same level.

## How it works

1. **Learn** (`level.py`, `ground.py`, `pieces.py`, `kit.py`). From the levels of one world on the disc: the materials
   of the ground, the pictures that join two of them and how they turn, the rise of each edge, what is wet, what moves,
   and the *pieces*: hills, ponds, buildings, flower beds with one material all around, which can stand anywhere that
   material is.
2. **Design** (`design.py`). A *plan* says what goes where: one of a few layouts seen in the game's battle maps
   (`fortress`, `moat`, `islands`, `river`, `terraces`, `lanes`, `outlines`), bases, crates, smaller regions.
3. **Build** (`build.py`, `canvas.py`, `shapes.py`, `objectives.py`). The plan is drawn with the world's own edges and
   pieces. What does not fit is left out and noted.
4. **Check** (`check.py`). A level is refused when a base, a crate zone, a flag or a pen cannot be reached, when a team
   starts nearer to the crates or to an enemy, when a base is not level, when edges do not match. The rest get a score:
   how far they are from the world's own levels (share of plain ground, edges, slopes, level ground, heights, number of
   pictures and objects). The best of `--tries` designs is kept.
5. **Write** (`save.py`). The seven files of a level, the crate zones' settings and, for the other battle types, their
   mission script.

It is not a trained network: 45 levels are too few to train one, and one would draw tiles that do not join. The rules
are read from the levels each time, so what comes out uses only what the game has.

## Plans: levels from a description

A plan is JSON, short enough for a person to write, or for an AI assistant given this page and a sentence such as
"a frozen moat around a keep, four teams". Places are `[x, z]` in tiles: x to the east, z to the south, 0 to 64, the
middle is `[32, 32]`.

```json
{"name": "Frozen Keep", "world": "snow", "goal": "deathmatch", "teams": 4, "symmetry": 2, "seed": 21,
 "rim": {"depth": 3},
 "regions": [
  {"kind": "water", "shape": "ring", "at": [32, 32], "size": [34, 34], "hole": 22, "gaps": [[32, 17, 4], [17, 32, 4]]},
  {"kind": "plateau", "shape": "square", "at": [32, 32], "size": [14, 14]},
  {"kind": "hill", "shape": "way", "points": [[26, 6], [26, 11]], "width": 4}],
 "landmark": false, "bases": [[12, 12], [52, 12]], "crates": [[32, 32], [32, 10], [12, 30]],
 "furniture": 0.16, "flowers": 0.05, "props": 26}
```

| Key | Meaning |
|---|---|
| `world` | `park`, `farm`, `desert`, `woods`, `snow`, `jungle`, `temple`, `space` |
| `goal` | `deathmatch`, `domination` (every world), `capture` (park, farm, woods, snow), `bombball` (desert, woods, snow, space) |
| `symmetry` | copies of everything around the middle: 2 (a half turn, as in the game's battle maps), 4, or 1 for none |
| `teams`, `bases` | the bases to place; with their copies they make the teams. At least 8 tiles from the sides |
| `crates` | crate zones; `[32, 32]` is the contested one and also gives blue crates. Not for Bomb Ball |
| `points` | Domination's flags |
| `rim` | the hills around the map: `depth` in tiles, `steps` 1 for a lower step before them, `gaps` `[[x, z, radius]]` |
| `regions` | drawn in order, each on what is there: see below |
| `landmark` | a large symmetric piece of the game's in the middle |
| `furniture`, `flowers`, `props` | how much of the map pieces cover (.1 to .3), pictures on the ground (.02 to .06), trees and rocks (10 to 40) |
| `ground` | 0 the world's most used ground, 1 its second |
| `textures` | the level (BUDDIES.DAT entry) whose textures are used; default: the world's first |
| `seed` | everything the plan does not say |

Regions: `kind` is `hill` (nobody walks up it), `plateau` (8 high, walked onto), `hollow`, `patch` (another ground, no
rise), `water` (lava in space). `shape`: `round`, `square`, `blob` with `at` and `size` `[width, depth]`; `ring` also
with `hole` and `gaps`; `way` with `points` and `width`; `outline` with `pick` 0 to 1, a shape of one of the game's own
regions. `edge` picks one of the edges the world has for it.

Advice that comes from the game's levels: bases 20 to 46 tiles apart on foot; one crate zone in the middle and one or
two nearer each team; hills not wider than about 9 tiles; ways at least 4 tiles wide; three to eight regions.

## Limits

- 2 or 4 teams from the designer. Tried in the PC port with the European disc; not with the USA disc, nor online.
- No tunnels, teleports, turrets or story missions.
- The bank of lava is closed to walkers, as on the game's SPACECITY: the computer's buddies would walk in.
