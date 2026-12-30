# Level generator

Makes new levels in the style of the game's own, or as far from it as asked, as `.tbmap` files for the editor and the PC port:
behind **Random** in the editor's **Generate** section ([below](#random-maps-in-the-editor)), `tools/tb_levelgen.py` and
[Create with AI](AI.md). It needs the game's files (`tools/setup.py`, or the launcher's) and numpy; nothing of the game is kept in
this repository.

```
python3 tools/tb_levelgen.py --world snow --out snow.tbmap --preview snow.png
python3 tools/tb_levelgen.py --world desert --goal domination --seed 7 --out dunes.tbmap
python3 tools/tb_levelgen.py --world farm --teams 12 --size 120 --crazy 4 --out chaos.tbmap
python3 tools/tb_levelgen.py --world farm --save-plan plan.json --out farm.tbmap
python3 tools/tb_levelgen.py --plan plan.json --out mine.tbmap
```

`--special manual,powerups` puts only those special things on it (default `all`; `none`). `all` leaves out `bigpads` (3×3 crate pads), which has to be named.

A level takes 5 to 20 seconds. The same options and seed give the same level from the same files: those of the disc and those that
the game writes without one give different levels.

## Random maps in the editor

**No AI is in it, and nothing leaves the computer.** `web/js/generate.js` is the page's section, with the two ways to have a map made
side by side, Random and With AI, each saying what it takes; `web/js/random.js` is this one's part of it, `tools/tb_randomdesk.py` answers it and
runs `tools/tb_randommap.py`, a program of its own that can be stopped.

- **How crazy** has five degrees (`levelgen/degrees.py`). They change the ground (layouts laid over one another, more small hills and
  ponds), what is on it (how many turrets, vehicles, power-ups, of any world) and the battle: what crates build, a rain of crates or
  very few, black crates in the middle, the worth of the flag in the middle, Buddies in a team. The size and the teams follow the degree
  unless they are chosen. A map asks for at most 72 Buddies in the whole battle, so that slower computers play it too; whoever starts it
  can have more. How long the battle lasts, the health and who plays are not a map's to say.
- Whatever the degree, a map has to pass `check.py`. While no design does, the next ones are on calmer ground.
- **What is asked is what is made** (`choose` in `tb_randommap.py`). A battle, a world or a size left open is one that goes with the rest: with
  8 teams never Capture, which is for 4, and with 10 never 64 tiles. The page does not let choices be made that no map can have, and says why.
- **The code** (`tb_mapcode.py`), as `33JH-Z000-0Q8Q`, holds every choice and the seed. A word or a number instead is a seed for the
  choices on the page.
- **The same map on every PC** takes three things. The worlds are learnt from the files that the game writes of its own, never from the disc
  (`OURS` in `tb_paths.py`; the launcher gives the folder as `TB_GAME_DATA` to an editor that has a disc). Sines and the like are
  rounded (`levelgen/exact.py`), as each system's last digits differ. And the code says which generator made it, and what
  the map has to come out like: when it does not, the page says so. **After a change to what comes out of a seed raise
  `GENERATOR` in `tb_mapcode.py`** (`tests/test_randommap.py` fails until then).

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

None of this is an AI: it is rules, read from the levels each time. An AI is the designer in step 2 when it writes the plan:
see [AI.md](AI.md).

## Plans: levels from a description

A plan is JSON, short enough for a person to write, or for an AI assistant given this page and a sentence such as
"a frozen moat around a keep, four teams". What an AI gets to know is in `tools/tb_ai.py`. Places are `[x, z]` in tiles: x to the east, z to the south, 0 to 64, the
middle is `[32, 32]`. With `"size"` (a multiple of 8 from 64 to 120, tiles a side) the map is bigger and places go from 0 to
that: the pieces, the flowers, the props and the most turrets and vehicles are counted by the ground, so a bigger map has
more of them, of the same measures.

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
| `teams`, `bases` | the bases to place; with their copies they make the teams, 2 to 12 (`capture` and `bombball`: 4 at most). At least 8 tiles from the sides |
| `crates` | crate zones; `[32, 32]` is the contested one and also gives blue crates. Not for Bomb Ball |
| `points` | Domination's flags |
| `rim` | the hills around the map: `depth` in tiles, `steps` 1 for a lower step before them, `gaps` `[[x, z, radius]]` |
| `regions` | drawn in order, each on what is there: see below |
| `landmark` | a large symmetric piece of the game's in the middle |
| `furniture`, `flowers`, `props` | how much of the map pieces cover (.1 to .3), pictures on the ground (.02 to .06), trees and rocks (10 to 40) |
| `ground` | 0 the world's most used ground, 1 its second |
| `about` | the idea, a sentence: the map's description |
| `pieces` | `[{"piece": number, "at": [x, z], "turn": 0-3}]`: pieces of the game's levels by their number (`look.py` draws the sheet) |
| `objects` | `[{"object": name, "at": [x, z], "turn": 0-3}]`: single trees, rocks |
| `pads` | `3`: pads of 3×3 crates for every team, with their picture and 12 piles (PC port, European disc). Default 2. Not for Bomb Ball |
| `toys` | what crates build: 6 pairs of toys' numbers, a pair for each pile (red crates, blue ones). Default: the world's |
| `pace` | times the wait between crates, .3 (a rain) to 5 (hardly any) |
| `black` | seconds between the black crates that fall in the middle, with one of the map's two special toys. Not for Bomb Ball |
| `buddies` | the most Buddies a team has, 4 to 12: the launcher proposes it |
| `worth` | points of Domination's flag in the middle, 1 to 5 |
| `turrets`, `vehicles`, `jumps`, `powerups`, `items` | special things: see below |
| `textures` | the level (BUDDIES.DAT entry) whose textures are used; default: the world's first |
| `seed` | everything the plan does not say |

Regions: `kind` is `hill` (nobody walks up it), `plateau` (8 high, walked onto), `hollow`, `patch` (another ground, no
rise), `water` (lava in space). `shape`: `round`, `square`, `blob` with `at` and `size` `[width, depth]`; `ring` also
with `hole` and `gaps`; `way` with `points` and `width`; `polygon` with `points`, any outline; `outline` with `pick` 0 to 1, a shape of one of the game's own
regions. `edge` picks one of the edges the world has for it.

Advice that comes from the game's levels: bases 20 to 46 tiles apart on foot; one crate zone in the middle and one or
two nearer each team; hills not wider than about 9 tiles; ways at least 4 tiles wide; three to eight regions.

## Special things

```json
{"turrets": [{"turret": "homing", "at": [24, 20]}, {"turret": "cannon", "auto": true, "at": [18, 14]}],
 "vehicles": [{"vehicle": "jeep", "at": [32, 12]}, {"vehicle": "tank from the toys", "at": [14, 32]}],
 "jumps": [{"from": [10, 28], "to": [28, 30], "back": false}],
 "powerups": [{"at": [32, 24], "drops": ["shield", "speed up"], "every": 60, "start": 20}],
 "items": [{"at": [20, 32], "item": "bazooka"}]}
```

- **Turrets**: `cannon`, `gatling`, `homing`, `flame`, `ice`, `laser`, `fourpack`, `deathray`. A buddy climbs on, or with
  `auto` it fires by itself. The game's battle maps have only the first sort, 2 to 4, mostly on a small plinth (`stand`,
  true by default); the others are in the story. One that fires by itself is of the nearest base's team, so it is refused
  within 14 tiles of an enemy's base.
- **Vehicles**: any of the game's by name, or `tank from the toys`, the one this battle's crates build. At most 4 kinds of
  turret and vehicle: the game on the disc has room for 8, and what the crates build takes the others (the PC game holds 32, but a
  made map keeps to what works everywhere). A
  bigger map takes more of them, but never more than 18, copies included: a battle on the disc holds no more at once (the PC game
  holds 64).
- **Launch pads**: `from` throws a buddy to `to`, 6 to 45 tiles; `back` puts a pad there too. They are pictures of the
  ground, so the world must have them: farm, desert, woods, snow (with another level's `textures`), jungle, space.
- **Power-ups** fall on a spot every so often. **Items** lie on the ground at the start, only in Bomb Ball.

## Limits

- 2 to 12 teams, on 64 tiles 8 at most; in Capture and Bomb Ball 4.
- Bigger maps: tried at 120 in Death Match with pads of 2 x 2 crates; the other battles and 3 x 3 pads are not.
- No tunnels, teleports or story missions.
- Lava burns who walks in. The way to every base and crate zone goes round it, and the computer's units walk round it too
  (docs/FORMATS.md, "Lines round painted lava").
