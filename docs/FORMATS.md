# Team Buddies (PSX) — reverse-engineered file formats

Reference for *Team Buddies (Europe)* (SCES-02986). All offsets are byte offsets,
all multi-byte values are **little-endian**. "u16/u32/s16" mean unsigned/signed
integers of that width; "8.8" means signed 16-bit fixed-point (8 integer bits,
8 fractional bits).

Coordinates come in two flavours in this game and it is important not to mix them:

- **World units**: 0–512 across the map, origin at a corner. Used by PND object
  instances.
- **Center-relative 8.8**: signed fixed-point relative to the map center
  (world 256). A tile is 8 world units, so `tile = 32 + value_8.8 / 512`
  (equivalently `world = 256 + value_8.8 / 256`). Used by PLD placement sections.

The in-game camera view is the tile grid **mirrored on Y** relative to the raw
data (calibrated against landmarks in the real game).

---

## BUDDIES.DAT — the master archive

Everything the game loads lives here: levels, models, textures, config tables,
text. ~187 MB, 1269 entries.

```
offset  size  field
0       2     "BD"
2       2     entry count (u16)          = 1269
4       4     unknown (u32)
8       ...   table: per entry { size (u32), start_sector (u32) }
```

Sectors are **2048 bytes**. An entry's data starts at `start_sector * 2048`.

⚠️ **Size-column quirk**: for large entries (notably the level BINDs) the `size`
field in the table is unreliable — it is shifted by one row. The real extent is
recovered from the BIND header instead. This quirk is also why a naïve
"append and update sector" repack hangs the game: see `tb_rebuild.py`, which
writes `size[next] = new_extent + 4` in the shifted column.

## Without the disc

The PC port's `--editor-data DIR` with no disc writes `DIR/estratto/files/<entry>.bin`, the archive's files that its battles have, made of
its own texts; `estratto/toys/` (its drawings of the toys, and `names.txt`) and `estratto/battles.txt`. `tools/tb_ours.py` puts them in
the folders of the disc's, by the disc's names, so every tool reads them the same way. What differs inside:

- **Ground**: each cell of a level's atlas is a drawing of the port's that stands for a picture of the game's. Its two upper rows of dots are
  two 64-bit numbers, a dot for each bit (`tools/tb_drawn.py`): the picture and one of its colourings. The lowest bits of the 16 colours of a
  row are the number of the colouring shown, so all the colourings of a picture share a cell.
- **Models**: a `.LOD` whose version is `0x8001` has no faces: where a part's stream and its length would be is the number of its shape, by which
  the HD look knows it. The lowest bit of the lengths `0x28` and `0x48` is a mark in both kinds.
- **Pictures** of things: `PMAS`, eight words with what they measure.

## BIND — nested container

504 of the DAT entries are BIND containers (levels, config bundles).

```
offset  size  field
0       4     "BIND"
4       4     file count (u32)
8       ...   table: per file { name (32 bytes, zero-terminated, DOS path),
                                offset (u32, from start of BIND), size (u32) }
              then the file data
```

Between consecutive files: 4-byte alignment **plus a 4-byte gap**.

## Levels

DAT entries **512–556** (~45 levels) are BIND containers. Entry 512 = BATTLEHILL
(shown in-game as "Cheeseburger Hill"; internal names ≠ displayed names).

| File | Contents |
|---|---|
| `<NAME>.TIM` | texture atlas (standard PSX TIM, 4bpp 1024×256, 64×64 cells, ~78 CLUTs) |
| `TIM.BND`, `MDL.BND` | additional textures / 3D models |
| `<NAME>.PLD` | placement data (spawns, units, AI paths…) |
| `<NAME>.PND` | terrain + object instances |
| `<NAME>.CL2` | collision |
| `<NAME>.PTH` | AI pathing grid (16416 bytes, SPACECITY 16496) |

Other useful entries: **818+** mission briefing text, **953** config bundle
(unit/weapon/static tables, crate recipes), **958** the 62 unit definition files,
**1263/1264** localized UI text, **15/16** toy names (EN/IT).

---

## PLD — placement data

```
offset  size  field
0       4     unknown (u32; six distinct values across levels, 744…2040)
4       4     unknown (s32; different in all 45 levels)
8       68    17 section offsets (u32 each), relative to byte 8
8+off   ...   section data
```

Sections are physically stored in order (0…16), so inserting/removing records in
a section means rewriting it and adding the delta to every later offset in the
table. Accessor in the engine: `section_base = pld_base + *(pld_base + 4*section)`
(the PLD pointer is advanced by 8 during setup, hence `arg = 4*section`).

All 17 sections, identified (readers found by scanning every `jal` to the
accessor and recovering the `a0` immediate; record shapes cross-checked
against all 45 levels):

| # | arg | what it is | shape | present in |
|---|-----|------------|-------|-----------|
| s0 | 0x00 | **team spawns + capture pads** | `u32 n` + n×8B `{x,z,w,h}` 8.8 | 45/45 (2–11) |
| s1 | 0x04 | **finale spots** — when the battle ends the survivors gather around one and the camera looks at it; with several, one is drawn at random (`rand % n`, `FUN_800717a0`) | `u32 n` + n×8B `{x, -, z, -}` | 44/45 |
| s2 | 0x08 | **hidden weapon crates** — `{s16 x, s16 pad, s16 z, s16 which}` (the `pad` word is overwritten with the terrain height before use). See below | `u32 n` + n×8B | 20/45 |
| s3 | 0x0c | **crate zones** — where the crates fall; settings: see "Crate zones" below. A computer's buddy goes to the nearest zone that has crates | `u32 n` + per zone `u32 m` + m×u16 half-tile indices | 41/45 |
| s4 | 0x10 | **litter of "That's Rubbish"** (`FUN_80072ed8`): marks the object found at each point with flag `0x10000` and counts it in `DAT_800be818`, or spawns resource `0x54` if the spot is empty. Only read when `d8ce == 1` (mission 1; 61 points) | `u32 n` + n×8B | 3/45 |
| s5 | 0x14 | **unused** — empty in every level, no reader | — | 0/45 |
| s6 | 0x18 | **placed units** — `u16 n` + `u16` highest side + 1 (at least 1), then 8B `{type, side|route, x, z}`. Placed in the story and in Capture only | see below | 34/45 |
| s7 | 0x1c | **obstacle outlines** — the edges a unit walks around when something is in its way (`FUN_80081ddc`), tied to the CL2 shapes; the editor makes them again (`tools/tb_walls.py`) | `u32 n` + per outline `u32 m` + m×12B waypoints | 45/45 |
| s8 | 0x20 | **unused** — empty everywhere, no reader | — | 0/45 |
| s9 | 0x24 | **unused** — empty everywhere, no reader | — | 0/45 |
| s10 | 0x28 | **teleport zones** — `{dest, flags, x0, z0, x1, z1}`: `dest` is the index of the paired zone, `flags` bit 8 = entrance (low nibble = effect variant), and the rect is in **half-tiles** (`tile = value/2`). Entering an entrance launches the buddy on a ballistic arc to the paired zone's centre (`FUN_80076dfc` and friends, with sound + effect). Loading also flags every vertex inside via `FUN_800a79f4(…,1)`, which makes the explosion code (`FUN_800ac1f0`) skip scorch marks (bit 0) and terrain deformation (bit 1) — so teleport pads never get cratered | `u32 n` + n×12B | 17/45 |
| s11 | 0x2c | **unused** — empty everywhere, no reader | — | 0/45 |
| s12 | 0x30 | **timed power-ups** (`FUN_80083818`, `FUN_8008397c`) — point *k* drops what timer *k* of the map's record in LEVELS.BIN says. See below | `u32 n` + n×4B `{x,z}` | 10/45 |
| s13 | 0x34 | **special parachuted crate** — reader in GAME (`0x800e46d0`): one crate at a random entry; never populated in the shipped levels | `u32 n` + n×u16 half-tile index | 0/45 |
| s14 | 0x38 | **computer buddies' forward posts** (GAME `FUN_800dfca8` and callers) — a waiting buddy takes the nearest post no teammate has. "Forward" and "home" are read from the distances to the bases, not from the code | `u32 n` + n×8B | 42/45 |
| s15 | 0x3c | **computer buddies' home posts**, same shape and users | `u32 n` + n×8B | 41/45 |
| s16 | 0x40 | **unit routes** — indexed 1-based by `FUN_80082054`; the *high byte* of an s6 record's `side|route` field selects the route (0 = none). At most 10. Like s7 with one more u32 at the start of each: 0 = loop, 1 = the last point does not lead back to the first | `u32 n` + per route `u32 open`, `u32 m` + m×12B | 33/45 |

Teleport pairing is visible straight in the data: most levels are perfect
involutions (A↔B two-way pads, both `0x0100`), while the bigger ones mix
`0x01xx` entrances with plain `0x00xx` exits — several entrances can share one
exit. WHORA's four zones are two pairs: the large entrance over tiles
x 55–58.5, z 25–29.5 (`0x0103`) sends you to the exit at tile (43, 27)
(`0x0003`). COUNTRYVILE has 41 zones (its tunnel network), SPACECITY 16 in
symmetric two-way pairs.

The s6↔s16 link is unambiguous in the data: across the 33 levels that use
either, the route index never exceeds the number of s16 entries, and usually
matches it exactly — PIGGYINTHEMIDDLE has three pigs with routes 1/2/3 and
three routes; TEMPLETANTRUM four lions with routes 1–4 and four routes; the
capture-vehicle levels give all four teams route 1 (one shared path).

Waypoint record (s7 and s16), 12 bytes:

```
0   u16  x, world units from the middle of the map (tile = 32 + s16 / 512)
2   u16  z
4   s16  direction x: the mean of the outward normals of the two sides that meet here, 4096 = 1
6   s16  direction z   (in a route that is not a loop: x >> 8 and z >> 8)
8   u32  distance to the next point, 46340 from the last one of a route that is not a loop
```

The game compares the distances to choose the shorter way round.

### s12 — the power-ups' timers

A map record of LEVELS.BIN has its number of timers at `+0x64` and the first one's index at `+0x68`. After the
records: `u32` timers, `u32` items, the timers (28 bytes), the items (`u32` toy numbers), `u32` crate zone rows, the
rows (40 bytes) to the end of the file.

```
0   u32  once: a single drop, which stays until taken
4   u32  every: seconds between two drops, less 16 (the game adds 400 ticks; read in the European disc only)
8   u32  seconds before the first drop
12  u32  seconds after which it stops, 0 = never
16  u32  1 in every timer
20  u32  first item
24  u32  items: one of them at random each time
```

Shipped timers use toys 64 to 83. The mission script's `+0x34` = 0 turns them off (five story missions). A point with
no timer drops nothing.

Header note: the first u32 is **not** constant across levels (six distinct
values: 744…2040); the second is a per-level value, different in all 45.

### Crate zones (s3 and LEVELS.BIN)

s3 has each zone's cells; what falls there is one row of ten 32-bit integers per zone in LEVELS.BIN (third table, the
level's `+0x74` count and `+0x78` first row), identical on the European and the American disc:
`[init0, init1, start0, start1, end0, end1, rate0, rate1, max0, max1]`. Stream 0 is the **red** (normal) crate, stream 1
the **blue** one, the "mega" crate of this document: the same size, and one blue crate in a stack turns the whole stack
blue, which builds the recipe's second column. Times are game ticks: 25 a second on the European disc, 30 on the American.

- `init0` and `init1` both drop red crates at the start, up to `max0`.
- A stream drops one crate at tick `start`, then one every `rate` + 1 ticks, while fewer than `max` of its crates wait in
  the zone and fewer than 40 are on the map; a drop that finds no room is lost, and the next is an interval later.
- `end` < 0: never stops. `end` = 0: only the crates at the start. `end` > 0: stops at that tick, or before, when the
  zone has dropped `(end - start) / rate` crates, **those at the start included**; when fewer than 5 of them are left
  each drop makes the interval a fifth longer (`rate * 4915 >> 12`).
- `end` other than 0 with `rate` 0 is a division by zero.
- On a map with crate zones of its own the PC port (its `runtime/crate_zones.cpp`, from protocol 32) changes this: a drop
  that finds no room waits for it, the blue ones first when 40 are on the map (195 when the battle has the launcher's
  "Battle limits" on Extended), and `end` is only a time.
- Each crate falls on a random cell of the zone.
- A zone without a row (the rows go with the first zones, so only the last can lack one): both streams from the start,
  `rate` 60 (the level's `+0x4c`, 60 in all 48), `max` 5, no end.
- A mission script's rule (record type 1) can start (`mode` 0: its streams wait until the rule fires) or stop
  (`mode` 1) crate zones. For each of its points `[x, z]` that is the zone whose centre is the nearest to tile
  `(x / 2, (127 - z) / 2)` and that the rule does not have yet, so moving or deleting a zone can change it. Firing adds
  the current tick to `start` and `end`: the times count from then, and an `end` of 0 or less is already past. A zone
  that a rule starts needs an `end` > 0, as all of the disc's have.

From the European disc's code; the start, the intervals, the totals, the default row and the blue stack were also seen
in battles on that disc. The mission script part and the American disc were not tried in play.

### s2 — hidden weapon crates

The reader is `FUN_80071650` (ENG, accessor arg 8), skipped entirely when
`_DAT_8004d8da ∈ {1,2,3}`. For each record it takes the 4th halfword (`which`,
0…9), looks it up in the byte table `DAT_800b57f4` = `[3, 4, 0, 1, 5, 7, 8, 12,
10, 17]`, and uses the result as an index into the **resource slot table** at
`0x8011a328` (slot 0 at that address; slots −2/−1 live just below at
`0x8011a320`). Then `res = slots[slot]`: if `res->type == 1` it spawns directly
through `func_0x800f23f4(res->id, &pos)` (gated by `_DAT_8004d8ca`), if
`type == 3` it skips, otherwise it builds a 0xc0-byte crate object
(`FUN_800734e0/73558/73640`).

The slot table is filled from two independent places:

| slots | filled by | contents |
|-------|-----------|----------|
| 0, 1, 2, 5, 6, 10 | `FUN_800ea2dc` (GAME), from `M_CRATECONTENTS.BIN` | recipes R1…R6, **normal** |
| 7, 8, 9, 12, 13, 17 | same | recipes R1…R6, **MEGA** (`FUN_800ea46c` maps normal slot → mega slot) |
| −2, −1 | same, hardcoded | SUGAR (62), AMMO (63) |
| **3, 4** | **`FUN_800713b4` (ENG), from the mission's LEVELS.BIN record `+0x7c` / `+0x7e`** | two per-mission toy ids, `0xffff` = none |
| 11, 14, 15, 16 | nobody | always null |

So `which` resolves like this:

| which | slot | weapon |
|-------|------|--------|
| 0 | 3 | LEVELS.BIN `+0x7c` (per mission) |
| 1 | 4 | LEVELS.BIN `+0x7e` (per mission) |
| 2 / 3 / 4 | 0 / 1 / 5 | recipe R1 / R2 / R4, normal |
| 5 / 6 / 7 | 7 / 8 / 12 | recipe R1 / R2 / R4, MEGA |
| 8 / 9 | 10 / 17 | recipe R6, normal / MEGA |

Confirmed on the running game: with INFORAPOUND loaded (`_DAT_8004d8ce = 0x1a`)
the live table held toy 49 in slot 0 — the R1 of *the mod's* set 26, not
vanilla's 42 — and slots 3/4 held 61 (ARMAGEDDON BARREL) and 57 (4-PACK
MISSILE), exactly the two u16 at `+0x7c`/`+0x7e` of mission 26's record.

Campaign levels use `which = 0` or `1`, i.e. the two per-mission ids — that is
what "hidden weapon" means in practice: **a level-specific weapon, usually one
from a later world**. The multiplayer maps instead use `which = 3…7`
(symmetric pairs), so they pull from the crate recipes and their `+0x7c`/`+0x7e`
are `0xffff`.

In the game they are not crates to open: the toy lies there from the start (a vehicle stands there), so the editor calls
them "items at the start".

**Any toy, in the PC port** (its `runtime/hidden_toys.cpp`): the package's `"hidden"` names a toy for a record, and the
port gives it one of the four slots nobody fills, or 3 and 4 when no record picks them; the loaders of vehicles and
weapons go through all 18 slots, so its model is there. A toy a recipe builds already takes that one's slot. So a map has 6 of
its own (4 when a record picks 0 or 1), no buddies, and its vehicles count among the 8 of a battle. From protocol 48
the port's list has 64 places instead of 18 and a battle holds 32 vehicles and 32 weapons (`web/js/limits.js`): a toy past
that is left out. In the PLD such a
record has `which` 2; in the page's data it is 100 + the toy (`tb_tbmap.py`, `split_hidden`). Tried in battles on the European
disc with every weapon, power-up, vehicle and turret the editor offers. The Pistol (36), which has no model, stops the
loading: the editor leaves it out.

---

## PND — terrain and objects

```
offset  size  field
0       4     "PSM0"
4       8     n_models (u16), n_instances (u16), 65, 65
12      n_models*32   model name list (32 bytes each)
        n_instances*20 object instances (see below)
        <extra list>  static objects: u16 count + count*20-byte records
        65*65*2       heightmap (s16 per vertex)
        <intermediate section> multiple of 20 bytes (secondary instance list)
        64*64*28      tile records
        <animation queue> (see below)
```

### Object instances (20 bytes)

```
0   u32   model index (into the name list)
4   s16   x (world 0–512)
6   s16   altitude
8   s16   z (world 0–512)
10  s16   record of STATICS.BIN: life and drops (see "Static objects")
12  s32   rotation field 1
16  s32   rotation field 2
```

The engine's level parser (`FUN_800a7fbc`, ENG) converts instances to world
coordinates as `wx = 64*x - 0x4000`, `wy = -64*alt`, `wz = 0x4000 - 64*z`
(world Y is down, so positive `alt` = up), and world maps to the tile grid as
`tile = (w + 0x4000)/512` (`FUN_800a79f4`). Hence
**`tile = (x/8, 64 - z/8)` — the z axis is mirrored, x is not** (same
transform as the extra list below). Instance `alt` equals the terrain height
under the object in vanilla data (mean |alt − h| ≈ 0 across all 45 levels —
a strong self-check for the frame).
`BSE_*` instances are the base buildings; moving one moves the base.

### Static-objects "extra list" (20 bytes)

Turrets and vehicles (see "Static objects"). `u16 count` then records of ten u16:

```
0,1  (unused, 0 in vanilla)
2    x (world)
3    altitude (16)
4    z (world)   — mirrored vs tile grid: visual z = 512 - z
5    type        — indexes STATICS.BIN; its first drop says which vehicle
6    (0)
7    rotation
8    (unused in vanilla) — repurposed as TEAM by the ENG patch
9    (0) — in the PC port 1: the tank that follows the toys; 0x100 + n: vehicle n (0 to 83), whatever the type
```

World transform: identical to object instances (`wx = 64*x - 0x4000`,
`wz = 0x4000 - 64*z` → `tile = (x/8, 64 - z/8)`). Spawn yaw =
`(-rotation) ^ 0x800` (`FUN_800a8780`). An old `(x + 18, ...)` empirical
calibration predated the exact tile-array offset fix and is obsolete.

### Heightmap, tiles, animation queue

- **Heightmap**: 65×65 grid of s16 vertex heights, row = z, col = x
  (`FUN_800ab6b0` samples vertex `(wx+0x4000)>>9 + ((wz+0x4000)>>9)*65` and
  bilinearly interpolates, picking the diagonal from the tile's flag bits 1–2).
  Runtime scale (`FUN_800a9744`): `h_world = -64 * h_file` — with 512 world
  units per tile that is **h_file/8 tiles, positive = up** (values are −20…56
  in vanilla, steps of 4 ≈ half a tile). Instance `alt` uses the same unit.
- **Tiles**: 64×64 records of 28 bytes:
  `[u16 atlas U (0–1023)][u8 V][4× s8 corner deltas in {0,±63} = 8 orientations]
  [u8 clut] + 16 bytes vertex colors (RGBA×4) + u32 flag`.
  ⚠️ The UV base corner is the **south** vertex of the quad, not the north one:
  after applying the delta-derived affine you must flip the sampled cell
  vertically or every sprite renders mirrored (absolute proof: the pads'
  painted arrows must all point toward the pad center).
  The vertex colours are 80 80 80 00 on every tile of every level. The flag is 3 when
  `|h(NW) - h(SE)| > |h(NE) - h(SW)|`, else 0 (98.7 to 99.7% of the tiles of the levels compared).
- **Surface map**: the 16 KB after the 4096 tiles (`tiles_start + 114688`), 128×128 bytes, a half-tile
  each, rows from the south (the .PTH's go from the north): 1 ice, 2 snow or sand, 3 water, 4 lava, 5 mud,
  7 poison, 0 anything else. The .PTH's low half byte is the same. The animation queue follows it, at
  `tiles_start + 131072`.
- **Ground types** (the .PTH's low half byte): what the ground does. The game reads it from the .PTH under every unit
  (EU `800AC6C4`, `800574DC`), the picture has no part in it. Measured in battles with the European disc:

  | type | ground | a unit on it |
  |---|---|---|
  | 0 | plain | walks 2.0 tiles in 10 ticks |
  | 1 | ice | starts slowly, then slides |
  | 2 | snow, sand | walks 1.4 tiles |
  | 3 | water | walks as on plain ground; puts out a burning unit |
  | 4 | lava | burns: dead in about 8 seconds |
  | 5 | mud | walks 0.96 tiles |
  | 6 | | hardly any grip; no level has it |
  | 7 | poison | as lava |
  | 8 | | about as plain; a few cells of PORKSCRATCHIN |

  With bit 0x10 (no-go for the computer) the type counts as 0, for everybody.
- **Teleport zones** (the .PTH's bits 5 to 7): 1 to 7, 0 for none. Only SPACECITY (its four islands), SPHINXJINX and
  ONYERBIKE have them. After the 16384 cells come eight lists, one per zone, the zones counted from 0
  here: `u16 count`, `u16` the list's own number, then per entry `u16` zone it leads to, `u16` teleport. A computer's unit whose goal is in another zone goes to that teleport (EU `800A8B6C`,
  `800D36A4`).
- **How the computer finds its way**, read in the code of the European disc and seen in battles without a window:
  - From a unit to its goal the game draws a ray (`800D1558`). Where it meets a line of the .CL2, coming from the line's
    free side, the unit walks round the outline (PLD s7) of that line's shape. Heights do not count. No-go cells
    alone do not turn anybody: they are for choosing a spot to go to.
  - Only units the computer moves look at the lines, the player's own team-mates too. The buddy the player walks with goes
    through them: at a cliff it is the slope that stops it.
  - Lava and poison turn nobody by themselves. A unit standing in them jumps all the time towards its goal (`800D725C`), so
    it hops over. The one refusal is in `800D36A4`: a unit in a teleport zone does not take a goal whose cell is exactly 4
    or 7. So on SPACECITY no computer heads into the lava; on the other levels with lava or poison they do, briefly.
  - The game's own lava has neither lines nor no-go cells round it. It is in short strips: units spend 0.1 to 0.9% of
    their time in it, 0.2 to 2 seconds at once. Painted lakes without lines: 1.9 to 3.7%, up to 12 seconds.
- **Lines round painted lava** (`tools/tb_walls.py` `burning_lines`, on every save): each lake painted in the editor gets
  a line and an outline at the end of the .CL2 and of s7, and loses them when it is painted over. With them
  computers spend a half to a tenth of that time in it, the player walks in as before. Lava that cuts the land in two gets
  none, not even with a bridge 20 half-cells wide: on such maps computers stood still at the bank for minutes. There they
  hop over, as on the game's own levels.
- **A pad's picture** is the 2×2 tiles centred on its s0 record (the coloured
  square with its arrows) plus one animation entry of type 1 per tile, each with
  frames of its own (the game recolours the frames for the team). Nothing in the
  files links it to the record: without it the pad works but nobody sees it.
  `tools/tb_padart.py` keeps the two together on every save, import and export.
  EWEFIEND and BOSSANOVA have no cells for it in their atlas and pads between
  tiles: a custom map made from them gets two cells and the colours from
  QUARRELSOMEQUARRY's atlas, and its pads the nearest place where one fits.
  Crate-launch zones (s3) have no picture of their own in any vanilla level.
- **A 3×3 pad** (custom maps of the PC port, `pad_size` in docs/TBMAP_FORMAT.md) is centred on a tile and its picture is
  3×3 tiles. No level has one: `tb_padart.enlarge` draws it from the level's own 2×2 picture into 6 free cells of the
  atlas (corner, side and middle, lamps off and on), turned for the 9 tiles. Most atlases have fewer free: the 2×2 picture's
  own 8 are used then, as such a map doesn't show it, and get their pixels back from the game's level when the pads are
  2×2 again (`restore_small`). A borrowed picture's (above) can't be: `padArt.room` says if there was room for the cells
  with the lamps off; without it the pads work and nobody sees them.
- **Animation queue** (`tiles_start + 131072`):
  `s16 n_tex` + `n_tex * 12-byte` animated-texture records, then
  `u16 n_desc` + `n_desc * 16-byte` descriptors whose field 0 is a **tile index**
  (`z*64 + x`). The animated pad arrows are 4 descriptors over the pad's center;
  moving a pad remaps them (`editor_server._repaint_pad`).
  Which tiles move goes by their picture: all the tiles with one move, with the same frames, turned with the tile.

The tile array starts at an **exact, fully sequential offset** — there is no
mystery gap:

```
off_extra = 12 + n_names*32 + n_inst*20
tiles     = off_extra + 2 + extra_cnt*20 + 65*65*2
```

(Historical note: an earlier heuristic located the array by scanning for a run
of valid-looking records; the tail of the heightmap usually passes that test,
so it locked on ~2 records early — shifting the whole map by 2 tiles and
wrapping the rightmost columns to the left edge one row down. Don't do that.)
Note the clut index goes well past 120 on the biggest levels (COUNTRYVILE uses
138 CLUTs).

---

## Weapon sets (BIND 0953) and the Weapon workshop

A weapon set is the PC port's (its `docs/TBWEAPONS_FORMAT.md`): `{"weapons": {number: {field: value}}, "shots": {...},
"toys": {...}}` with only what differs from the game, by the port's field names and inside its ranges
(`tools/tb_weapons.py` has the same table and the same checks). Nothing of the disc is in one.

- The game's own values come from the player's disc while the editor runs: `WEAPONS.BIN` (89 records of 25 `s32`),
  `PROJECTILES.BIN` (82 records of 27 `s32`, then 82 `u32` classes), `TOYS.BIN` (class, index, picture) and
  `VEHICLES.BIN` (176 bytes a record; words 1 to 3 are its weapons), with the toys' names of DAT entries 15 to 17.
  What the game decides by a weapon's number in its code (the sound that lasts, the upgraded mark, shots thrown like
  grenades, the weapons with code of their own) is a list in `tb_weapons.py`.
- A map's own set is `mods/<entry>/weapons.json`, saved with the map (`edits.weapons` of `/api/save`) and put at the
  top of its `.tbmap`; importing a package brings it back.
- A set on its own is a `.tbweapons` file (a zip with `manifest.json` and `weapons.json`) in the game's `weapons/`
  folder beside `maps/` when the launcher runs the editor, else in the data folder's `weapons/`
  (`tb_paths.WEAPON_SETS`). `/api/weaponsets`, `/api/weaponset/<file>`, `/api/weaponset` (save),
  `/api/weaponset_delete`, `/api/weaponset_file` (the file's bytes, for a download) and `/api/weaponset_import`.
- A set can add up to 4 weapons to the game's: weapons from 89, shots from 82, toys from 180, a weapon and a
  shot with `like`, the game's one they start as, and what changes of it. A map's crate recipes can name those toys; an ISO keeps the disc's toy there.
- A weapon made in the workshop is `mine/<id>.json` in that same folder (`tools/tb_workshop.py` has its fields): the
  weapon it started from, the game's shot it fires, only what was changed, its looks by model folder ("s" and the folder
  for its shot's), its name and icon. Saving it writes `<id>.tbweapons` beside `mine/` too, the set the launcher lists.
  `into()` writes it into a set as a new weapon, with a shot and a toy of its own; or, when the player wants one of the
  game's gone (`place`), over the weapon of that toy, its changed shot in that weapon's own record when it alone fires it,
  or else a new one. A shot that is the game's as it is keeps its number: what the game's code ties to it stays.
- `model_like` (a shot): the game's shot whose model it flies with; without, its own, or for a new one that of its `like`. The models are the `P_*.LOD` of the
  folders of the weapons that fire them; a shot without one is only its light and its trail.
- `icon_png` (a toy): its picture, a base64 PNG of 64 x 64, RGBA of 8 bits, at most 16 KB.
- A model built in the workshop (`web/js/shapes.js`, `builder.js`) is kept as its pieces, and as the HD drawing the server
  makes of their faces (`tools/tb_shapes.py`), in `hd_models`: flat colours only.
- `hd_textured` (a weapon, by the mesh's hash like `hd_models`, at most 8 of 192 KB): a model with one picture on it, as
  `tools/hd_textured_obj.py` writes it. The workshop makes one when a piece has a picture or came as an .obj with its .png:
  `web/js/sheet.js` puts the pictures and the plain colours of the other faces on one sheet. `hd_models` then has the same
  model with the pictures as coarse patches of colour, for a computer that can't draw the other. Such a model has no
  team's colour: when a piece has one, there are only the patches.
- The workshop is a page of its own, `/weapons` (`web/weapons.html`, `web/js/workshop.js`): `?weapon=<id>` opens it on that weapon,
  `?new` on the choice of a new one. With `TB_EDITOR_WEAPONS=1` the server is started for it alone, with no map, and `/` is that page too.
- `/api/workshop`, and by POST `/api/workshop_save`, `_delete`, `_model` (an .obj to an HD drawing, by
  `tools/hd_arm_obj.py`, or with its .png by `tools/hd_textured_obj.py`), `_build` (the pieces' faces to one, or with `png` to a textured one)
  and `_file` (a `.tbweapons`) are the workshop's.
- The map editor has only what puts those weapons in a map (`web/js/mapweapons.js`, "Your weapons" in Crates). The map has a copy, found again
  by its name: POST `/api/weapons_in_map` says which it has and whether the player's was changed since, `/api/map_weapon` puts one in, brings it up to
  date with its number (`id` and `without`) or takes it out (`without`).
- `TB_GAME_RUN`, set by the launcher, is how to start the game: JSON `{"args": [the game, its disc], "ini": its settings,
  "cwd": its folder}`. With it the workshop has "Try it in the game" (POST `/api/workshop_try`): the game starts with
  `--battle-now players=1 cpus=1 map=0 type=0 toys=0 limit=0 give=<weapon>`, `TB_WEAPONS` a set with the weapon alone, a new one
  that the Uzi 9mm's crate builds, and `TB_INI` a copy of the settings with the HD graphics on. With HD off in the player's settings the answer is
  `needs_hd`, and the page asks first (`"hd": true` once they said yes). `give` is the weapon player 1's Buddies start with.
- A weapon in a buddy's hands (`tools/tb_hold.py`, `/api/hold/...`): the weapon folder's `WEAP_n.PAD` holds the buddy's
  poses, in the buddy's skeleton by the bones' names; the two words after a frame's bones are where the weapon's own LOD
  parts go. The first run of frames, up to where every bone is back at its start, is the shot; what follows is not it.
- The game loads a model folder once for all the weapons of a battle that use it. A weapon of a set that shares one keeps
  its own look in a buddy's hands (team-buddies-online #142); on the ground, in flight and on a vehicle it has the game's.

## Crate recipes (BIND 0953)

Member layout: ten config files (TOYS, POWERUP, PROJECTILES, WEAPONS, VEHICLES,
ACTION, PERCEPT, ATTITUDE, BUDDIES, STATICS), then 41 `N_CRATECONTENTS.BIN`
(28 bytes: `u32 6` + six `u16` pairs normal/mega in the 180-toy space), then
25 `N_BT_*.BIN` label files.

Recipes are **per mission**, not per world: `FUN_80083304` (ENG) is called with
`a0 = _DAT_8004d8ce` (the mission index) and picks BIND member `mission + 10`
— and the CRATECONTENTS files start exactly at member 10, so **mission M uses
`M_CRATECONTENTS.BIN`**. `_DAT_8004d8d4` overrides the index when it is not -1
(written by ENG `0x800a5368` and GAME `0x800f14b0`). The `N_BT_*.BIN` names
(PARK_AREA, JUNGLE_AREA, ALL_FLAME_WEAPONS…) are just labels on some of the
indices — they do **not** group missions.

In a **battle** the mission's set is not used: BATTLE SELECT's TOYS row picks one of the `N_BT_*.BIN` sets, which have
the same layout. A map of the PC port can bring its own (`crates` in `tbmap.json`, docs/TBMAP_FORMAT.md): they replace
all of them. The editor's **Crates** section edits that key; where an ISO can be built, saving also writes the mission's
`M_CRATECONTENTS.BIN`.

The six pairs are the six piles the game knows, the same for every team: 1 crate; 2 side by side; 2 stacked; 4 flat;
4 as a wall (2 wide, 2 high); 8 as a cube. The first toy of a pair comes from a pile of red crates only; one blue
(mega) crate in the pile is enough for the second.

What comes out goes by the toy's class (`TOYS.BIN`): a weapon or a power-up lands on the ground; a buddy joins the team,
or leaves health and ammo if it has 4 already; a vehicle appears, or leaves health and ammo if the map is full.

With pads of 3×3 crates (`pad_size`, PC port only) there are six more piles and pairs, listed in docs/TBMAP_FORMAT.md.

The red toy of some piles is also what a battle's teams start with, by its index alone, with no check of its class:
"2 stacked" (and "4 as a wall", in some battle types) as buddies, "1 crate" as their weapon. A toy of another class
there gives whatever has that index among the buddies (or the weapons), so the editor offers only the right class.

**At most 8 vehicles.** The function that lists the vehicles to load (European disc: GAME `0x800F6B44`) writes them in
an array of 8 on the stack and never checks: from the ninth on it overwrites saved registers. In game (European disc) 8
start and 9 or 10 stay on the "BATTLE" screen. A place goes to each recipe slot, normal and mega, whose toy is a vehicle
or a turret (**the same one twice takes two**), to each of the map's two special toys (`LEVELS.BIN` `+0x7c`/`+0x7e`)
that is one, and to each kind in the extra list that is not in the array yet. A tank that follows the toys (below) is
one of the crates' own by then and takes none, unless the recipes build no vehicle.

From protocol 48 the PC port has room for **32** on a custom map, whatever the launcher's "Battle limits" says, counted the
same way. Past them the battle starts all the same: a placed vehicle of a kind with no room becomes another one, and a
bigger pile's toy is left out. The console's video memory holds the pictures of about 20 different ones: with the HD
graphics off, a model past that wears another's. The editor's numbers are in `web/js/limits.js`: the new ones when the
launcher that opened it can start a battle (`TB_GAME_RUN`, which came after 0.19), the disc's otherwise.

A toy's files: vehicle, DAT entry `1120 + index`; weapon, `1058 +` the first `u32` of its `WEAPONS.BIN` record (4 +
100 × index); buddy, `1004 + index`, the super ones (36–43) with the plain one's. Each has its models (`.LOD`) and most
an icon (`.ICO`, a 64 × 64 TIM). The power-ups' icons are files of entry 0, by the third field of `TOYS.BIN` (62 =
`AMMO_CA.TIM` and on; the list is in `tools/tb_toys.py`). The editor reads them from the disc while it runs.

---

## LOD — 3D models (MDL.BND)

Each level's `MDL.BND` is a BIND of `*.LOD` model files (validated on all 121
unique models across the 45 levels; parser in `tools/tb_lod.py`):

```
file:   char name[32]   u32 (0x80000000 | n_lod)   lod_block × n_lod
lod:    u32 0x28   u16 959 (version)   u16 n_parts   char name[32]   part × n_parts
part:   u32 0x48   header[72]   geometry[gsz]
header: u32 0x7fc0   u32 ?   u32 RGB base color (0x7f7f7f = neutral)
        bbox min/max as 2×(3×s16 + pad)   char tex_name[8] ("no_tex!" = none)
        char bound_name[28]   u32 0   u32 gsz
```

Bytes after the first NUL of every name field are exporter garbage (stale heap),
not zeroes. `tex_name` refers to a TIM inside the level's `TIM.BND` (matched
case-insensitively, `.TIM` appended). A `.LOD` may hold up to 3 levels of
detail; the richest one (most vertices) is the display model.

**Geometry** is a stream of `u32` tags `[u16 code][u16 aux]`, `0x00000000`
terminated, driving a **15-slot vertex register file** (a GTE-friendly
vertex cache):

- `code` packs three fields: `f0 = (code>>10)/4 − 1`, `f1 = ((code>>5)&31)/2 − 1`,
  `f2 = (code&31) − 1`.
- `aux` bit15 = 0 → **vertex load**: 36 bytes follow = 3 vertices + 3 normals,
  stored into slots `f2, f1, f0` (in that order). The 18 s16 payload layout is
  scrambled: `[a0 b0 a1 b1 a2 b2 c1 c2][n1c n2c][n0a n0b n1a n1b n2a n2b][c0 n0c]`
  where vertex k = `(ak, bk, ck)` with normal `(nka, nkb, nkc)`, |n| ≈ 4096.
  A load tag is *not* a face.
- `aux` bit15 = 1 → **primitive**: `v0 = f0`, `v2 = f1`, `v3 = f2` (slot
  indices); `v1 = ((aux&0xff)>>2) − 1`, negative → triangle `(v0,v2,v3)`,
  else quad `(v0,v1,v2,v3)` in **perimeter order** (triangulate as a fan
  `(v0,v1,v2)+(v0,v2,v3)`, *not* as a PSX strip).
- `aux` bit14 = 1 → 8 bytes of UVs follow (4 × u8 pairs in vertex order,
  pixel coordinates into the part's TIM; triangles use 3 + padding).

Model axes: `a` = vertical (positive up), `b`/`c` horizontal; 1 tile = 512
model units (= 64 × the 0–512 world-data unit). Untextured parts use the header
RGB as flat color; TIM color 0 is transparent (alpha-tested foliage).

**Coordinate frames** — all derived from the engine code (`FUN_800a7fbc`
world conversion + `FUN_800a79f4`/`FUN_800ab6b0` world→tile indexing), and
cross-checked in data (instance `alt` ≡ terrain height; pad↔base claiming
distances):

| entity                | tile-frame position                  |
|-----------------------|--------------------------------------|
| PLD s0 / s6 / s3      | direct (`tile = 32 + s16(raw)/512`; raw s0/s6 values are world units) |
| tile array, heightmap | row = z, col = x (not mirrored vs world) |
| PND instances         | `(x/8, 64 − z/8)` — z mirrored       |
| PND extra list        | `(x/8, 64 − z/8)` — same transform   |

World Y points down (`h_world = -64*h_file`, `wy = -64*alt`), so a rotation
by `+θ` about world Y appears as `−θ` in a Y-up viewer. Instance yaw comes
from `r1`: angle = `(r1>>16) & 0xfff` (`0x1000` = full turn), flipped to
`0x800 − angle` when `|s16(r1 & 0xffff)| > 500`; the runtime stores the
negated angle. Extra-list spawn yaw = `(-rotation) ^ 0x800`.

---

## Object catalogs

### Units — the 62 space (PLD s6 `type`)

DAT entry **958** is a BIND of **62 `ST*.BIN` files, one per table slot, in
order** — this is the authoritative catalog of s6 types (the engine walks the
BIND entries and the runtime table `DAT_80119b00` in parallel, `FUN_800834bc`).
Verified in game: 15=`STLION`, 22=`STPIG`, 32=`STSHEEP`.

```
0–7   buddies: COMMANDO, ST, KUNGFU, MEDIC, STEALTH, SUPER, ESKIMO, LEGION
8–29  humans/animals: FARMER, SHEPHERD, YETI, BAYWATCH, TARZAN, PENGUIN,
      POLARBEAR, LION, HIKER, RAM, MONKEY, CAMEL, BULL, HORSE, PIG, LIZARD,
      SEAL, GRIZZLY, DOG, CAT, PUFFIN, DOG
30    PRETTY (per-team objective)   31 CYBORG   32 SHEEP   33 NINJA   34 GHOST
35    HOSTAGE (objective)           36–43 DUMMY1–8 (empty)
44    FROZENSCIENTIST (objective)   45 CAMELSUPPLY
46–48 MECHLASER, MECHBOSS, MECHGATLING
49    BOMBDOG (objective)           50 TARGETDOG   51 SCIENTIST2   52 BADDIE
53    ALIEN   54 HOOLEYALIEN   55 WOLF   56 SCIENTISTCP   57 EWEBOSS
58–61 CAPTURE PIG / PENGUIN / SHEEP / DOG
```

Types 30/35/44/49 take a special path in the spawner (added to a per-team
objective list via `+0xa6` on the type struct). Preload is self-feeding from s6,
so a placed unit brings its own resources (a placed lion spawns anywhere).

#### Hard limit: 20 preload entries (a level with too many units won't load)

The preload pass is `FUN_800e2bb8` (GAME). It builds the list of unit types to
register in a **20-entry `u16` array on the stack** (`sp+16`, frame
`addiu sp, sp, -80`, saved regs at `s0@56 s1@60 s2@64 s3@68 s4@72 ra@76`) and
there is **no bounds check anywhere**. The list gets:

* 1 fixed entry (type 1);
* +1 type 0x22 when `_DAT_8004d8da == 1`, +1 type 0x32 when `iRam8004d8dc != 0`;
* +3 (0x30/0x2e/0x2f) on mission 0x16, +1 (0x39) on mission 0xe;
* +1 for every crate-recipe slot whose resource has class 3 (i.e. a recipe that
  yields a *unit*), scanning slots 17→0;
* **+1 per s6 record — not per distinct type.** Ten legionnaires cost ten
  entries; `DAT_80119b00[type]` is indexed by type, so the duplicates just
  overwrite each other and leak 0xc4 bytes each (`FUN_800e2ebc` →
  `FUN_80074584(3, type)` is a lookup, not a load, so no model is duplicated).

Consequences of overflowing, byte-exact:

| entries | write lands on | effect |
|---------|----------------|--------|
| 21…30 | saved `s0`…`s4` (`sp+56`…`sp+75`) | the caller resumes with corrupted registers → bad access → freeze on a **black screen right after loading** |
| 31+ | saved `ra` (`sp+76`) | `jr ra` jumps into garbage |

Vanilla never gets close: the busiest level is INFORAPOUND with 13 records (2
distinct types), then INFLAMMABLECANNIBALS with 10. **Keep the total s6 record
count ≤ 16** and there is headroom for the system entries in every mission.

The limit is liftable: patch E in `tools/tb_patch_eng.py` grows the frame to 168
(`-80 → -168`, the 12 saved-register offsets shifted by +88) so the buffer at
`sp+16` holds `PRELOAD_SLOTS = 64` entries. Nothing else depends on the count —
`uRam8010e6c0` is written and never read, and `DAT_80119b00` is indexed by type
(62 slots), not by entry. What still scales per record is the preload
allocation `FUN_8003d44c(entries * 0xc4)`: 64 entries ≈ 12.5 KB against
vanilla's ≈ 2.5 KB, and that allocator returns **0** when the arena is short,
which would leave `DAT_80119b00[type]` pointing near address 0 — the next
suspect if a level with very many units still fails to load.

#### The REAL hard limit: the unit pools (9 buddy-class slots)

The preload buffer was only the first ceiling. The engine keeps four
fixed-capacity unit pools, initialised in GAME (`0x800e3400`) by
`FUN_8007490c(desc, cap)` and allocated from with `FUN_800749c4` (a free-index
list). Their entry arrays are **packed back-to-back in BSS with zero slack**:

| pool | desc (GAME) | cap | array | stride | what |
|------|-------------|-----|-------|--------|------|
| 1 | 0x8010e6c4 | 16 | 0x801124ec | 0x3a4 | vehicles / big objects (`FUN_80070e48`) |
| 2 | 0x8010e6dc | **9** | 0x80110524 | 0x388 | **buddies, humans, mechs** (`FUN_80071440`: types 7, 8, 10, 13, 18, 35, 46-48, 51-53, 56-57 + class 2/4) |
| 3 | 0x8010e6f4 | 8 | 0x8010e724 | 0x3c0 | animals (types 15, 20, 55 + class 1) |
| 4 | 0x8010e70c | 17 | 0x80115f2c | 0x10 | small per-unit records |

**The bug (vanilla)**: when a pool is exhausted, `FUN_800749c4` returns the
sentinel index **0x8000**; no caller checks it. The alloc helper then writes to
`array + (-32768) * stride` — for pool 2 that is `0x80110524 - 0x1C40000 =
0x7E4D0524`: a bus error, or (via the pointers derived from it) wild memory
corruption → the black screen the 10th buddy-class s6 unit causes. Measured
live: cap=9, count=10, cur=0x8000. Vanilla data never exceeds 8 same-class
units (WHORA's 8 legionnaires), so the game never hits it.

**The fix (patch F in `tools/tb_patch_eng.py`)**: the s6 spawner block in ENG
(`FUN_8006f5e4`, 0x8006f8f0-0x8006fa1c) is rewritten to check pool 2
(`count < 9`) and pool 1 (`count < 16`) before `FUN_80071440` and **skip the
record** (reusing the existing skip path at 0x8006f8e4) when full: the level
loads, the extra units simply don't spawn. The space for the guards comes from
caching `team*228` in s7 (dead in the block — reassigned at 0x8006fa24 before
any use) and absorbing the load-delay nops. Same window also caps the per-type
spawn-point array at 8 (see above). NB the menus' 3D world scene and the
attract demos run through this same spawner (MNU mirrors the pool layout), and
the R3000 load-delay slot is real: an early version of this patch that used a
loaded register in the next instruction corrupted every unit's team pointer.

**Patch G (tb_patch_eng.py) lifts the pool to 24 slots** by relocating the
array to `0x801E6114` — the top 0x5600 bytes of RAM made permanently
allocator-free by shrinking the heap-arena size in its init (SYS `0x8003d41c`:
the alignment `and` becomes `addiu size, size, -0x5600`; every mode's arena
ended ≤ 0x801EB714, so every mode now ends ≤ the new base). Rebased refs: 3 in
ENG, 7 lui/addiu pairs + 2 loop counts (8→23) + the walk bound (9·904→24·904)
+ the init cap in GAME. Crucially the entries also need **global IDs**:
`FUN_800e3458` reserves a block of `16+8+9 = 33` ids (`FUN_80040a98(33)`) for
pool1+pool3+pool2 — grown to `16+8+POOL2_CAP`; without this the extra entries
get ids the allocator hands out again later (handle-table aliasing → circular
lists). MNU/MPLR never touch the pools (zero references) so only ENG+GAME+SYS
are involved.

**Patch H fixes the root allocator**: `FUN_800749c4` (the generic fixed-cap
free-list allocator used by pools, team rosters, everything) has NO exhaustion
check in vanilla — on a full list it reads `free[count]` past its own carved
array (the arena packs them back-to-back, so that's the neighbour list's data)
and links garbage indices: circular lists, wild writes. Rewritten in-place
(28 words) to return a clean `0xffff` when `count >= cap`. Callers that check
-1 (e.g. the roster attach `FUN_80078d34`) now fail gracefully: a unit beyond
the **6-per-team roster** still spawns, it just isn't registered as a team
member (the 6-slot member array at team+0x38 is inline in the 0xe4-stride
struct — growing it would need another relocation).

Remaining practical limits with all patches applied: 24 pool slots for
buddy/human/mech units (shared with runtime crate-spawned units), 6 roster
members per team (extras spawn unregistered — spread units over two teams like
vanilla WHORA's 4+4 to stay native), 8 spawn-points per type (9th+ of the same
type spawn without a respawn slot).

### Static objects (`STATICS.BIN`)

DAT entry **953** → `STATICS.BIN`: `u32 version, u32 count (188), u32 pairs`, then 64-byte records, then a table of
8-byte pairs `(u32 toy id, u32 how many)`. A record is a **behaviour, not a model**, and the table is the same in every
level (built into the runtime table by `FUN_80093a44`, stride 0x48, read from `DAT_800bffb0`):

```
0   char[32] name
32  u32   flags       0x20 = takes no damage, 0x80 = a base; others not fully understood
36  u32   life
40  u32   (purpose unverified)
44  u32   number of drops
48  u32   its first drop in the pair table
52  u32   chance to leave them when it breaks, of 4096
56  u32   (purpose unverified)
60  u32   (purpose unverified, larger for big objects)
```

The game reads it in two ways:

- **Object instances** (bytes 10–11): the life of the object and what it leaves when it breaks. The model is the
  instance's own. Seen in game: a tree with record 8 (life 5) breaks at one tank shell and leaves health, with 164
  (life 40) it takes more of them, with 120 (flag 0x20) it never breaks.
- **PND extra list** (`type`): the game takes the record's **first drop** only and uses that toy's index in its class
  as a **vehicle index** (`FUN_800a7fbc`, `FUN_800a8780`), whatever the toy's class. So the list places vehicles and
  turrets, never trees or buildings: the 16 turret records give vehicles 30–45, and the others whatever index their
  first drop happens to have. The vehicle's model is DAT entry `1120 + index`. The pool holds 18 vehicles,
  those that crates build included. Past the 18th the loader (ENG `0x800A8780`) sets each one up at address 0, and it is
  missing; the PC port leaves them out from its protocol 35. A pile opened with all 18 standing leaves health and ammo.
  With the launcher's "Battle limits" on Extended the port's pool holds 64, and it refuses a map that places more than 64.
- **The tank that follows the toys** (the PC port's own, from its protocol 31): a record whose last `u16` is 1, 0 in all
  the game's levels, places the vehicle this battle's crates build instead of its type's. The type stays when they build
  none, and in older versions of the port: the editor writes 6, a baby tank.
- **Any vehicle** (the PC port's own, from its protocol 32): a last `u16` of 0x100 + n places vehicle n (`VEHICLES.BIN`'s
  index, the model's DAT entry less 1120). The editor writes type 6 under it too. Every vehicle was tried in battles on the
  European disc: they appear, and the computer's buddies drive those they get in.
- A battle has room for **8 vehicles** in all, those the crates build included; with 9 it never starts (32 in the PC
  port from protocol 48). How they are
  counted: "Crate recipes" below.

| extra-list types | what appears |
|---|---|
| 113, 115–117, 121–129, 131–133 | the turret of that name |
| 6, 7, 8, 24, 118 | baby tank |
| 13, 22, 36, 164, 173, 183, 185 | baby tandem tank |
| 135 / 137 | laser bike / baby ice tank with a flame thrower |
| the other 75 with a drop | bicycle |
| the 83 without drops (29, 38–112 mostly, 130 "TurretLightening"…) | not predictable: memory nobody set is read |

The playable levels only have turrets there. Tested in game on the European disc: the vehicles appear, and the baby
tank can be driven and fires.

> An earlier hypothesis mapped `type = toy_id + 26` against the 180-name toy
> table (entries 15/16). That was a coincidence of names and is **wrong**:
> 117 is "Gatling (Auto)", not the toy-table "Ankh". Always use STATICS.BIN.

### Crate build recipes

DAT entry **953** per-area `N_CRATECONTENTS.BIN` / `BT_*_AREA.BIN`: `count` +
u16 pairs `(normal_toy, upgraded_toy)`, one pair per crate. Toy IDs index the
180-name table (`toy_names_it.txt`, `id = string_index - 1`). Verified in game
(a flame-tank recipe built the expected toy).

### Other config (entry 953)

`TOYS.BIN` (180 × 12-byte records: class, index-in-class, f2),
`VEHICLES.BIN` (84 × 176-byte, model at +72), `WEAPONS.BIN`, `POWERUP.BIN`,
`PROJECTILES.BIN`, `PERCEPT.BIN`, `ATTITUDE.BIN`, `ACTION.BIN`. Turret models are
DAT entries 1150–1165.

---

## Engine notes

- **Level loader** `FUN_800a7cec` (ENG.BIN): accesses BIND entries by index
  (0=TIM, 1=TIM.BND, 2=MDL.BND, 3=PLD, 4=PND, 5=CL2, 6=PTH), copies the PLD to
  RAM at `0x800c04f8`.
- **Base ownership → team.** A base takes the team of the nearest s0 spawn; a
  spawn's team owns the nearest base. This is dynamic, so spawning next to an
  enemy base can flip it. Pads are recolored at runtime (blue = unowned).
- **Placed-object team** `FUN_800a8780`: at load each extra-list object is given
  the team of the nearest **owned base** instance (scan of `DAT_800bd900`,
  stride 0xf4, flag&1, owner ≠ dummy). In practice only AI bases are owned at
  that moment, so a placed turret is always hostile to the player — which is why
  the team patch (below) exists.
  The PC port (from protocol 32) reads the record's team field itself: team n is the
  team that starts at base n, without it (or without that base) the team of the nearest
  base, players' bases included, and allied teams are spared.
- **MIPS load bases** (for Ghidra headless, import one binary at a time):
  SCES `0x80014dec`, ENG.BIN `0x80051954`, GAME.BIN `0x800c4240`,
  SYS.BIN `0x80038f80` (from OVERLAY.DAT).

---

## The ENG.BIN team patch

`tools/tb_patch_eng.py` gives placed extra-list objects a real team field, since
the on-disc format has none.

- **Field**: `f8` (record offset +0x10, always 0 in vanilla) becomes the forced
  team. `0` = vanilla behaviour (nearest-base scan preserved), `1–4` = team.
- **How**: two in-place rewrites, no code cave (the compiler's load-delay `nop`s
  are absorbed; ~38 instructions total):
  - **Parser** (`0x800a835c–0x800a83bc`): the runtime rotation word becomes
    `(-rot & 0xfff) | (f8 << 12)` — team smuggled in the high bits of rotation.
  - **Assignment** (`0x800a8780`, `0x800a8830–0x800a8908`): extract the team from
    the high bits, mask rotation back to `0xfff`; if team ≠ 0 write it to
    `+0x238` and skip the scan, else run the original (recompacted) scan.
- **Safety**: vanilla bytes are verified before patching, the patch is
  idempotent, `ENG.BIN.orig` is created as backup, and `--revert` restores it.
- **Caveat**: in the game mode that already forces team 1 (`_DAT_8004d8ce==0x1e`)
  the field is ignored (the branch precedes the read). ENG.BIN ends exactly where
  GAME.BIN begins in RAM, so there is no slack for a code cave — hence the
  in-place approach.

Verified on real gameplay: a team-1 auto turret ignores the player and fires at
enemies.

---

## PAD0 — skeletal animation data (.PAD)

Every animated global model folder (buddies, animals, weapons) pairs its
`.LOD` with an `AGENTn.PAD` / `WEAP_n.PAD` file:

```
0    "PAD0"
4    u16 n_frames
6    u16 n_bones            (== part count of the paired .LOD)
8    per bone: char name[32] + n_frames * 8-byte frame records
```

Bone names are meaningful: `bone_back`, `bone_heel_l/r`, `bone_toes_l/r`,
`bone_palm_l/r`, `bone_fing_l/r`, `eyes` (Commando); `backbone`,
`l_front_hoof_bone`, `tail_bone`, `exit_1_lion` (Lion).

### The 8-byte frame record

Recovered from the running game with a read watchpoint on a PAD buffer in
RAM: the evaluator is `FUN_800ADDA0` (ENG) and the unpacker it calls is at
`0x800B1778`. Reader: `tools/tb_pad.py`.

```
w0, w1 = u32 LE pair
rot_x = ((w0 >> 16) & 0xff) << 4        PSX angle units, 0x1000 = full turn
rot_y = ((w0 >>  8) & 0xff) << 4
rot_z = ( w0        & 0xff) << 4
tx    = s16( (sra(w0 << 1, 19) & 0xffc0) | (w1 >> 26) )    14 bits
ty    = s16(  sra(w1 << 6, 19) )                           13 bits
tz    = s16(  sra(w1 << 19, 19) )                          13 bits
```

So each frame packs 3 rotations at 8-bit precision (scaled ×16) plus a
signed translation, in the model's y-down space (a Lion's legs come out at
±x, front/rear at ±z, the tail behind — an unambiguous sanity check).

The evaluator negates the three angles (`subu` + `andi 0xfff`) before
building the matrix (`0x800b0e84`) and writes 32-byte PSX `MATRIX` entries;
the animation table itself is `R_ANIMATIONS.BIN` (member 5 of the 0955 BIND,
parser `FUN_800958a4`, 0x8c runtime structs at `DAT_800bcae4`, channel
bookkeeping in `FUN_80095d64`).

**Still open — posing a model:** applying `v' = R·v + T` per part scatters
the parts, because `.LOD` vertices are already in a rest pose in model
space: the bone transform must be applied as a *delta* against a bind pose
that has not been identified yet. Until then the editor previews models
statically (turrets get a data-driven rest-pose approximation).

Turret models have **no PAD**: their assembly comes from elsewhere
(VEHICLES.BIN records or code).

## Teams

How many teams a level has is the number of its pads (PLD s0), in order: team n is pad n. The editor's Teams list
(Teams section) works the rest out from them (`tools/tb_teams.py`, `web/js/teams.js`). Read from the European code:

- **Teams in play** = the least of the players and computer teams chosen, the map's slots in DAT 956 and its pads (ENG
  `8007075C`), at most 4. DAT 956 gives the first units; the map has 4 slots, but maps 0, 34, 37 and 45 have 2. It is not
  part of a `.tbmap`: the PC port gives every team of a custom map first units, and plays up to 12 teams, on one PC and
  online (`MOST_TEAMS` in its `runtime/tbmap.h`; up to 6 before that, and such a build refuses a map with more). The
  groups of animals and guards a map places (PLD s6) have places of their own beside them.
- **Most players** of a battle: its record in DAT 3, or `battles[].players` in a `.tbmap`. The export writes the number
  of pads there, and the port never plays more teams than the map has pads.
- **House and flag pole**: each pad in its turn takes the nearest one no other has taken (GAME `800E3214`), however far.
- **How many buddies a team can have**: 4, written in the game's code. The PC port plays with up to 12, the places a team's
  record has for its members: `"buddies"` in a `.tbmap`, for the player to change before a battle.
- **Who starts where**: team n at pad n in the story, Capture and Bomb Ball. In Death Match and Domination the game draws
  the order, and online the port draws it for every battle. `"starts": "fixed"` in a `.tbmap` turns both draws off.
- **Alliances** (type 8 records of the mission script) go by team number, one way, and are read in every battle type.
  Allies can't hurt each other. The disc's Death Match scripts end when *one* team has anybody left, which two allies
  never reach: with sides, each side gets an ending (type 5) of its own, true when none of the other teams is left. Of
  its teams, those with somebody left win. A sensor lists at most 4 teams: against more, the ending has two conditions, a
  sensor each. Everyone on their own with 5 teams or more, the port itself waits for the last one. Points (type 14) stay per
  team.
- **Goals** of Capture and Bomb Ball (sensor mode 6) name their team by number: they are renumbered when teams change
  places on the list.

## Mission script

A battle's or mission's rules: who wins, who loses, what happens meanwhile. DAT entry 558 + slot (resource id
0x22f + slot, 54 slots; which slot a map uses for each battle type: `MISSION_SLOTS` in `tools/tb_mission.py`). In a
`.tbmap` it is `rules/<type>.bin`. Read from the European code (loader ENG `8006FDA8`; every tick ENG `800A6A8C` runs
the endings GAME `800F0038`, the rules `800ED5D8` and the sensors `800EBEB0`) and checked on the 54 scripts of the
disc, which `tools/tb_mission.py` reads and writes back byte for byte. Tried in the running game (European disc, Death Match): endings by a clock
and by a held zone, a crate dropped by a rule, zones of mode 2 and 3. What is marked *open* was not found.

**Sensors** measure something, **conditions** compare a sensor with a number, **rules** and **endings** act when all
their conditions hold. A record names another by its place among the records **of its own type**, from 0. Places are
in half-tiles (0-127), z mirrored: an object's is `(x, 128 - z)` in the PLD's half-tiles, the others' cell
`(x, 127 - z)`, a zone's near edge `127 - h - z`; the ground animation's are tiles.

Header, 0x38 bytes: `+0x10` twelve s16, the number of records of type 1, 2, 3, 4, (5 + 13 + 14 + 15), 6, 7, 8, 9, 10,
11, 12 (the engine allocates from them); `+0x28` s16 records, `+0x2a` s16 start actions; `+0x2c` s32 time limit in ms
(-1000 none); `+0x30` s16 sensor shown on screen (-1 none), `+0x32` s16 out of how many; `+0x34` s32 0 = the level's
timed power-ups (PLD s12) are off. Then the start actions (u32, type 4 records run once at the start), then the records.

| Type | Record | Read by |
|---|---|---|
| 1 | **rule** | GAME `800EDE64`, tick `800EE6D8`, effects `800EE834` |
| 2 | **when a unit comes back**, in Capture: unit type, how many steps after it died (25 a second), one word not read. The tools call the second one `health` | ENG `80071920` |
| 3 | **sensor** | GAME `800EC1C4`, `800EC638`, `800ED204`, tick `800EC2E0` |
| 4 | **condition or action**: sensor A, op, value, sensor B (-1 none) | ENG `80072528` tests, `80072788` acts |
| 5, 6 | **ending**: the listed teams win (5) or lose (6) | GAME `800F06F0`, `800F09E0` |
| 7 | **craters** made at the start: n, then x, z, radius (its low byte), darkening / depth | ENG `80071AEC` |
| 8 | **alliances**: n enemies, n allies, team, flags, *open*, crate stack on its pad, the lists | ENG `80071C8C` |
| 9 | **turned prop**: angle (4096 a turn), x, z; the prop nearest | ENG `80071EFC` |
| 10 | **ground animation** a rule can change: x, z, w, h in tiles, then two frame ranges | ENG `800967D4` |
| 11 | **object colour and health** at the start: team (9 grey, -1 keep), health (-1 keep), x, z | ENG `800720B8` |
| 12 | **smoke** with its sound along a line: x0, z0, x1, z1 from `+0xc` | ENG `80083D5C`, `80083E58` |
| 13 | **bonus goal**: recorded if the mission is then won | GAME `800F1A44` |
| 14, 15 | when the time is up (or the points limit reached) **most points win** (14) / **fewest lose** (15, unused) | GAME `800F1E00` |

**Sensor**: `+4` its own number, `+8` mode, `+0xc` who counts (0 everybody, 1 the teams playing, 2 animals and
civilians, 3 only the buddy a player controls), `+0x10` n unit types, `+0x14` n teams (-1 any), `+0x18` n zones,
`+0x1c` on: 0 off (its conditions are false), -1 always, else a count that actions change; `+0x20` strength (modes 2 and
3 only: elsewhere left-over bytes), `+0x24` n props, `+0x28` first owner, `+0x2c` n items; then units (type, 0), teams
(team, 1 = its animals: team + 4), props (type, 0), items (type), zones (x, z, w, h).

| Mode | Measures |
|---|---|
| 0 | the listed units on the map, or how many of the listed teams have anybody left; nothing listed: a counter of its own |
| 1 | the same inside its zones |
| 2 | a zone that changes health by its strength a second: below 0 it hurts, above 0 it heals |
| 3 | a zone with its own temperature (strength -80 freezes) |
| 4 | a zone taken by the team alone in it |
| 5 | a clock, ms |
| 6 | a goal: capture's pens, bomb ball's goals (owner = its team) |
| 7 | the listed items (one script; whether lying or carried is *open*) |
| 8 | how many are riding the listed props (vehicles) |

**Ops**: 0 `==`, 1 `<`, 2 `>` the value; 7, 9, 11 the same against sensor B; 8, 10, 12 against B's on count; 13 the
zone was just taken (1) or left (0); 14 the zone belongs to team *value*. Actions: 3 take from, 4 add to the sensor; 5
lower, 6 raise its on count; 15 and 17 start a clock from zero, 16 and 18 stop it; 19 writes a number in the player's
data (*open*); 20 shows a message.

**Rule**: s32 mode, then u8 counts at `+8` crate zones, `+9` not read, `+0xa` units at a place, `+0xb` units anywhere,
`+0xc` conditions, `+0xd` objects, `+0xe` props, `+0xf` crates, `+0x10` ground animations, `+0x11` rules made ready
again, `+0x12` sensor strengths, `+0x13` 0; s16 `+0x14` points for the zone's team, `+0x16` for the others; u32 `+0x18`
props to bring in. The lists follow in this order: crate zones (x, z), units anywhere (type, n), units at a place (type,
n, x, z), conditions and actions, objects (x, z), props (x, z), crates (x, z, 0, kind = PLD s2's), animations, rules,
strengths (sensor, value), props to bring in (type, n, x, z). Modes: -1 nothing more, 0 start / 1 stop the crates of the
zone nearest (0: none fall there before), 2 send in units, 3 take the units in the zone away, 4 / 5 switch objects on /
off, 6 paint them in the zone's team colour, 7 bring in props. A rule runs once, until a rule (itself too) makes it
ready again; one of mode 4 starts as already run, except in Domination and in mission 29. With other modes than 4-6 the
listed objects, and always the listed props, must be **destroyed** first.

A rule takes the object of the PND **nearest** its place when the battle starts, however far, and keeps to that one (ENG
`800ABD20`). The distance is in three dimensions, from the ground's height at the place to the object's own; flag poles
(`BASE_FLAG`) are passed over, and so is what is not in the PND (turrets, vehicles, units). Tried in a Death Match on the
European disc: with a house moved 10 tiles in the PND alone, breaking it did nothing for its rule, and breaking the tree now
nearest did. Type 11 wants the object **at** its place; the code does not check that there is one.

So the editor has the person choose an object and writes a place where the game finds that one (`web/js/follow.js`); when it is
moved, the places of the rules about it go with it, in the scripts of every battle of the map, and so do those of the
crate zones. Of a rule whose place is more than 3 tiles from any object, it says so and changes nothing.

"When 2 of these 4 houses are destroyed" takes several records: a sensor with nothing listed (a counter), a rule for each
house that adds 1 to it, and the rule or ending that tests it. The editor shows those as one event (`counted` in
`web/js/script.js`), as long as nothing else changes the counter; one it makes tests "more than 1", so that two houses
that break in the same instant are not missed.

In a Death Match and in Domination the teams get the bases in an order drawn for each battle (ENG `80071078`), so a
place says nothing about whose base it is.

The crates a rule drops are the **black** ones (GAME `800EF270` makes each one black with `800E9120`): big, not to be picked
up, with one of s2's ten choices inside, 0 and 1 the map's own two toys. On Sphinx Jinx each of the two green squares
drops one in the middle of the map, with the Plane and the Motorbike; the square's ground animation goes grey and a second rule makes
it ready again after 60 seconds. Tried in a Death Match on the European disc: a buddy walks over the square, the crate falls.
The editor shows them as black crates and switches (`web/js/specials.js`). On a map with "Items at the start" of its own
the PC port emptied the map's own two toys before protocol 33, so such a crate gave what crates build; from 33 it keeps
them when a rule of the battle picks one.

**Ending**: s8 n conditions, s8 n teams (-1 all), s8 n unlocks, u8 message when lost, u8 kept but its reader is *open*,
u8 not read, u8 message when won (255 the usual), u8 not read, s32 n missions; then conditions, teams, unlocks, and the
missions to have done for the unlocks.

The engine's records have room for, per rule: 2 of each list, 6 conditions, 4 animations, rules and strengths; per
sensor: 4 unit types, teams and zones, 2 props and items; per ending: 10 conditions, 4 teams (8 when it unlocks nothing: they go on into the unlocks' place), 4 unlocks, 7 missions.
More would write over what follows.
The loader has room for 4 start actions (ENG `8006FDA8`).

What the code takes for granted, and the editor's templates (`web/js/script_edit.js`) keep to:

- A rule that gives points needs the zone: a condition 13 of its own (0 in Capture), or another rule with a 13 and the
  same clock (GAME `800EFA10`). With neither it reads through a null pointer.
- Units sent in join the group of the PLD's placed units (s6) of their type (GAME `800EEB08`), and only missions and
  Capture set those groups up (ENG `8006F5E4`). Without one they would join the first player's team.
- A sensor keeps 13 of the units it counts in its zones (GAME `800EC964`); nothing checks for more.
