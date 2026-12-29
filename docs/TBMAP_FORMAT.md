# The .tbmap format (custom levels)

> The same text as the PC port's [docs/TBMAP_FORMAT.md](https://github.com/mattiadelfranco/team-buddies-revival-pc/blob/main/docs/TBMAP_FORMAT.md), which is the reference: the port
> reads these files, this editor writes them. Paths like `runtime/...` and `launcher/...` are the port's.

A `.tbmap` file is one custom level for the PC port: a level of the game, packed with what the port needs to show it
and to send it to other players. This page is the reference for whoever writes or reads one: the level editor
(`tools/tb_tbmap.py` in teambuddies-level-editor), `tools/tbmap_pack.py` here, the game (`runtime/tbmap.cpp`,
`runtime/cdrom.cpp`) and the launcher (`launcher/app.cpp`, Maps page). How to use them is in
the port's [CUSTOM_LEVELS.md](https://github.com/mattiadelfranco/team-buddies-revival-pc/blob/main/docs/CUSTOM_LEVELS.md).

Format version: **2** (`tbmap::FORMAT`). Format 1 packages are read as before; format 2 adds the settings of the
base map a level may change ([Format 2](#format-2-the-levels-own-settings)).

## In short

```
my-level.tbmap                 a zip archive (stored or deflated)
├── manifest.json              what the level is: id, name, author, base map, battle types
├── level.bind                 the level as one BIND (the game's own container) ...
├── level/                     ... or its 7 files one by one
│   ├── <NAME>.TIM             ground texture atlas
│   ├── TIM.BND                more textures
│   ├── MDL.BND                3D models
│   ├── <NAME>.PLD             placements: spawns, bases, units, crates, AI paths
│   ├── <NAME>.PND             terrain: heights, tiles, objects
│   ├── <NAME>.CL2             collision
│   └── <NAME>.PTH             AI path grid
├── textures/                  optional: pictures drawn in place of the game's textures
│   └── <16 hex digits>.png
├── hd/                        optional: HD models of the level's own
│   ├── models.json            what they stand in place of, and where the others stand
│   └── <name>.tbht
│                              format 2, all optional:
├── rules/<type>.bin           a battle type's own rules (mission script)
├── units/ST<NAME>.BIN         unit stats in place of the base map's
├── loading.png                the battle's loading picture
├── music.mp3                  the battle's own music, in place of the game's track
└── weapons.json               the level's own weapon set (the port's docs/TBWEAPONS_FORMAT.md)
```

Nothing in a package runs as code: the game reads the level as one of its own, and the pictures are only drawn.

## The archive

- A zip file: each entry **stored** (method 0) or **deflated** (method 8). No encryption, no zip64, at most 4096
  entries. Folder entries are ignored. A `\` in a name counts as `/`.
- Whole file at most **32 MB** (`MAX_PACKAGE_BYTES`); one entry at most 32 MB unpacked, all entries together at most
  64 MB unpacked.
- Every entry's CRC-32 is checked.
- The files may sit at the top of the archive or all inside one folder (a zip made from the package's folder):
  the folder that holds `manifest.json` is the package's top. Entries outside it are ignored.
- Names are compared without regard to case (`MANIFEST.JSON`, `Level/`, `Textures/` are fine).
- Any other file is left alone: room for later formats and for tools (a preview, a loading picture, notes).
- The extension is `.tbmap`; the game and the launcher look only at files with it.

## manifest.json

A UTF-8 JSON object (nesting at most 32 deep).

```json
{
  "format": 1,
  "id": "mattia.flat-quarry",
  "version": "1.0.0",
  "name": "Flat Quarry",
  "author": "Mattia",
  "description": "Quarrelsome Quarry without its cliffs",
  "base": 6,
  "modes": ["deathmatch", "capture"]
}
```

| Key | Type | Required | Meaning |
| --- | --- | --- | --- |
| `format` | number | yes | 1 or 2. A package with a newer format than the game knows is left out (with a line in the log): the player needs a newer game. |
| `id` | string | yes | The package's identity: `a-z`, `0-9`, `.`, `-`, `_`, at most 64 characters. Convention: `author.level-name`. Two packages with the same id: the second one read (by file name) is left out. A newer version of a level keeps its id. |
| `version` | string | no | Free text (at most 32), shown in the launcher. Convention: `1.0.0`. |
| `name` | string | no | The level's name (at most 64): the launcher, the waiting room, BATTLE SELECT. Missing: the id. |
| `author` | string | no | At most 64 characters. |
| `description` | string | no | At most 512 characters. |
| `base` | integer | yes | The game's BATTLE SELECT map (0 to 45) the level stands in for (below). |
| `ground_pictures` | object | no | Which pictures of `textures/` are grounds that the level's maker painted with, by hash ([below](#grounds-of-the-makers-own)). |
| `modes` | list of strings | no | The battle types offered: `deathmatch`, `bombball`, `domination`, `capture`. Only those the base map has count. Missing or empty: all of the base map's. An unknown name makes the package invalid. |

Control characters in the texts become spaces; longer texts are cut.

### The base map

A level does not stand alone: the game knows a map by its BATTLE SELECT number, and from that number it takes the
battles (types, most players and each one's rules), the unit stats, the loading picture and the music. `base` names
that map; the package's level replaces its files while the custom level is picked. In format 1 everything else is the
base map's; format 2 can change each of them (below). The sky and the look are the level's own files.

`base` = n is the game's BUDDIES.DAT level entry 512 + n in the level editor's numbering (the European disc,
SCES-02986; entry 513 + n in the port's own count). The level editor's `--import` puts a
package back as the edit of entry 512 + `base`.

| base | map | base | map |
| --- | --- | --- | --- |
| 0 | Battle Hill | 25 | Temple Tantrum |
| 6 | Quarrelsome Quarry | 31 | Space City |
| 8 | Sphinx Jinx | 34 | Footie Loose |
| 11 | Flock Rocking Bleats | 35-41 | Virtual Brutality ... Pork Scratchin' |
| 17 | Ice Scream | 42-45 | Flog Raw ... That's Rubbish |
| 21 | Chocks Wahay! | | (the launcher's table: `kMapNames`) |

## The level

The level is what the game reads for a map: the **BIND** of a BUDDIES.DAT level entry, 7 files in a fixed order.
A package has it either way:

**`level.bind`**: the BIND as it is.

**`level/`**: the 7 files one by one, directly in `level/` (no subfolders). The game puts them together in its own
order, by their names' endings:

| # | File | What it is |
| --- | --- | --- |
| 1 | `<NAME>.TIM` | the ground's texture atlas (PlayStation TIM, 4 bpp, 1024 x 256: 64 x 64 cells, with CLUTs) |
| 2 | `TIM.BND` | a BIND of more textures (objects, units) |
| 3 | `MDL.BND` | a BIND of the 3D models (LOD) |
| 4 | `<NAME>.PLD` | placements: spawns, bases, units, crates, turrets, AI paths |
| 5 | `<NAME>.PND` | terrain: 65 x 65 heights, 64 x 64 tiles, object instances |
| 6 | `<NAME>.CL2` | collision |
| 7 | `<NAME>.PTH` | AI path grid (16416 bytes) |

`<NAME>` is the level's internal name (`QUARRELSOMEQUARRY`); it must be the same for the four files that carry it.
Exactly one file per ending; any other file in `level/` makes the package invalid. The file formats themselves are
the game's, described in [FORMATS.md](FORMATS.md).

### BIND layout

```
offset  size   field
0       4      "BIND"
4       4      file count (u32, little-endian): 7
8       40 x 7 table, per file: name (32 bytes, zero-padded, upper case, no path),
               offset (u32, from the start of the BIND), size (u32)
...            the files' data, in table order
```

As the game's own BINDs are laid out (`tbmap::make_bind`): the first file starts right after the table; each next one
starts at the next multiple of 4 after the one before, plus a 4-byte gap; the BIND ends with the same alignment and
gap. The game finds files by the table, so another layout still loads, but this one is byte-identical to the disc's.

Checks: the BIND starts with `BIND`, has exactly 7 files, each inside it, and is at most **8 MB** (`MAX_LEVEL_BYTES`).
The PC port gives the game 16 MB of RAM, so a level may be much bigger than the disc's (about 320 KB); the grid stays
64 x 64 cells.

Units: a level may place up to 24 humans and mechs (PLD block 6) and list 64 units to load; past that a unit is left
out. In battles the game places no PLD block-6 units for now.

## textures/

Optional pictures drawn by the hardware renderer in place of the game's texels while the level is picked
(`runtime/texpack.h`). Each is `textures/<hash>.png`:

- `<hash>`: 16 lower-case hex digits, the 64-bit hash of the texels it replaces. The renderer hashes the 64 x 64 texel
  square of the texture page that holds what a primitive draws (or the primitive's own box when it crosses squares),
  with 6 texels of its edge repeated around it, as straight RGBA8 colours after the CLUT
  (`ai_up::hash`, `runtime/ai_upscale.cpp`). Do not compute it by hand: run the game with
  `TB_TEXTURE_DUMP=<folder>` and it writes every square it draws as `<hash>.png`; redraw those and keep their names.
- The PNG: 8-bit grey, grey + alpha, RGB, RGBA or palette (1 to 8 bits), not interlaced, any size: it covers the same
  square, scaled (a 256 x 256 picture over a 64 x 64 square shows its detail at resolution scale 4).
- Alpha: opaque or not at 50% (the game's texels have nothing in between).
- A package's pictures win over the `textures/` folder next to the game. Other names in `textures/` are ignored; a PNG
  that cannot be read counts as none (one line in the log).

Pictures change only what is drawn, never the game's memory.

### Grounds of the maker's own

A picture that the maker painted the ground with is a tile of the level like the others, in 64 x 64 dots and sixteen colours in
`TIM` (in columns added at its right, up to 40 of 64 dots), and `textures/<hash>.png` is the whole picture, drawn in its place. The
manifest's `ground_pictures` says more about it, by the same hash:

```json
"ground_pictures": { "43a7ecbf4f0df6ce": { "name": "Bricks", "ground": "plain", "edges": "soft" } }
```

- `edges`: `soft`, the picture ends in a wavy line a little inside its squares, and the ground beside goes on up to there; `straight`,
  or missing, it fills its squares. Only how the ground looks.
- `name` and `ground` (`plain`, `lava`, `poison`, `water`, `ice`, `snow`, `mud`) are the level editor's: the game does not read them.
  What the ground does is in `PTH`, as everywhere.

What the game does not know there is left out, and never makes a package invalid.

## hd/

Optional 3D models with a picture on them, as round and detailed as their maker likes, for the HD graphics (`runtime/hd_scene.h`). A
model stands in place of one of the level's own objects, or decorates. **They change what is seen and nothing else**: an object
is walked into, shot at and burnt as the original that is hidden there, and a decoration is walked through. Battles play out the
same for who has the HD graphics on and who has not. Without them, or on a graphics card that cannot draw them, the level's own
objects are seen and the decorations are not. Versions of the game that do not know this folder leave it alone.

`hd/models.json`:

```json
{
  "instead_of": [
    {"object": "FRN_Tree_RoundLarge", "model": "candy-tree", "size": 1.4}
  ],
  "placed": [
    {"model": "tower", "at": [41.5, 33.5], "turn": 30, "shadow": 1},
    {"model": "candy-tree", "at": [36.5, 34], "size": 0.7}
  ]
}
```

| Key | Meaning |
| --- | --- |
| `object` | in `instead_of`: the name of an object in the level's PND, capitals or not. All objects of that name change. Of a tree only as long as it stands: a burnt one leaves the game's stump |
| `model` | the file `hd/<model>.tbht`, in small letters |
| `at` | in `placed`: where, in squares from the map's corner: the two numbers the PND has for an object, divided by 8 |
| `size` | times the size the model was made in, 0.01 to 64; missing: 1 |
| `turn` | degrees, -360 to 360, beside how the object it stands for is turned; missing: 0 |
| `up` | squares above the ground, -64 to 64; missing: 0, its foot on the ground |
| `shadow` | in `placed`: how large a shadow it throws on the ground, 0 to 1, 1 as a tree's; missing: none |

An object keeps the shadow the game's has. The game draws an object only while its own shape is in the picture: a model much
larger than what it stands for goes away too early at the picture's edge.

`tools/hd_scene_model.py` makes the `.tbht` from a GLB (as Blender exports it) or an OBJ with its PNG:

```
python tools/hd_scene_model.py tower.glb my-level/hd/tower.tbht --height 2.6
```

It is the record of a weapon's `hd_textured` ([TBWEAPONS_FORMAT.md](https://github.com/mattiadelfranco/team-buddies-revival-pc/blob/main/docs/TBWEAPONS_FORMAT.md)), in the game's units (512 a square) and axes
(down is more), its origin on the ground.

Limits: 256 files of at most 8 MB each (more: the package is not used); a picture of at most 2048 x 2048; 8192 decorations. The tool
makes models of up to 100,000 triangles. A model or an entry the game cannot use is left out with a line in the log, and the level
plays without it.

The game makes simpler versions of a model of more than 1,000 triangles itself, and draws those where the model is seen so small that
they differ by less than a pixel: there is no need to bring any. If all models together are too much for the graphics card's memory,
the pictures and shapes that take most of it are made half as fine until they fit; none is left out.

## Format 2: the level's own settings

`"format": 2` and any of these; whatever is left out stays the base map's.

```json
{
  "format": 2, "id": "mattia.quarry-wars", "name": "Quarry Wars", "author": "Mattia", "base": 6,
  "battles": [
    {"type": "deathmatch", "players": 6},
    {"type": "capture", "players": 4, "rules": 38}
  ],
  "starts": "fixed",
  "music": 5,
  "crates": [[38, 112], [39, 113], [28, 104], [40, 114], [30, 106], [2, 3]]
}
```

| Key / file | Meaning |
| --- | --- |
| `graphics` | What the map is made for: `"hd"` the HD graphics (BETA), `"sd"` or missing the original ones. A label, for lists of maps and for the level editor, which draws the map that way: the game plays the map with the player's own graphics, and players with either play it together. The level editor asks for it when a map is made and always writes it. |
| `battles` | The battles BATTLE SELECT offers on the level: 1 to 4, one per `type` (`deathmatch`, `bombball`, `domination`, `capture`). `players`: the most teams, players and computer teams together, 2 to 12 (default 4; a build that knows up to 6 refuses a level that says more). The teams start at the level's own bases (PLD block 0), up to 12, and a battle never has more teams than those: a higher number counts as the bases. `rules`: the game's map (0 to 45) whose battle of that type gives the rules (its mission script: teams, alliances, win conditions, spawns); default the base map's, else the first of the game's maps with that type. With `battles`, `modes` is not used. |
| `starts` | Which base each team starts at. `"fixed"`: team 1 at the first pad, team 2 at the second and so on, in every battle, online too. `"shuffled"` or missing: drawn for Death Match and Domination, and for every battle online. The editor's Teams list writes it. Older builds of the port ignore it and draw. |
| `buddies` | The most buddies a team can have, 4 to 12. The launcher proposes it for a battle on the map, and whoever starts the battle can pick another. Missing: 4, as in the original game. The editor's Teams list writes it. Builds of the port that know up to 6 refuse a level with more; still older ones ignore it and play with 4. |
| `music` | The battle music: one of the game's 8 tracks, 0 to 7 (the channels of `TEAMBUDG.XA`; Battle Hill plays 0, Space City 7). |
| `crates` | The 6 crates' toys: 6 pairs `[normal, mega]`, toy numbers 0 to 179 (`TOYS.BIN`'s order; the level editor's Crates section edits them, with their pictures). They are the map's default toys; the host can pick another set before a battle (builds of the port up to 0.15.0: these replace every choice). |
| `pad_size` | `3`: every team's pad takes 3×3 crates instead of 2×2. `crates` then has **12** pairs: the 6 above, then the larger piles, in this order: 3×1, 3×1 two high, 3×2, 3×2 two high, 3×3, 3×3 two high. The s0 records of the `.PLD` say the same (the pad's low corner is 384 past a multiple of 512, not 256) and the ground has the 3×3 picture. European disc only, and only builds of the port that know the key. Past 32 vehicles and turrets, 12 buddies or 32 weapons in all (8, 12 and 12 before protocol 48), the largest piles give what the cube of 8 gives. Absent: 2×2. |
| `big_crates` | The level editor's own: the 6 larger piles' toys of a map that went back to 2×2 pads, so that they are there if it goes to 3×3 again. The port ignores it. |
| `pad_ground` | The level editor's own: the ground under each 3×3 pad before it was one (tiles, heights, animations, the 2×2 pad that was there), by the pad's first tile. It comes back when the pad goes. The port ignores it. |
| `zones` | The crate zones' own settings: one row per zone (PLD block 3's order) of 10 integers `[init0, init1, start0, start1, end0, end1, rate0, rate1, max0, max1]` (normal and mega crates, game ticks); the level editor writes them from its crate zone settings. See the port's docs/TBMAP_FORMAT.md. |
| `powerups` | The timed power-ups, one per point of PLD block 12, in its order, when the edit changed them: `{"once": bool, "every": s, "start": s, "end": s, "items": [toy numbers]}`, the values of a LEVELS.BIN timer (docs/FORMATS.md, "s12"). The level editor writes and reads them; a build of the port that does not know them leaves the base map's timers. |
| `hidden` | What lies at the points of the level's PLD block 8 when a battle starts (Bomb Ball and story missions only), one per point in its order: a toy, 0 to 179, or -1 what the point's own record says. No buddies, at most 32 vehicles in the battle, those the crates build and those placed on the map included, and 32 weapons; the battle's list holds 64 toys. Before protocol 48: at most 6 different toys that the crates don't build (4 when a point picks one of the base map's own two) and 8 vehicles. Past those limits a point has what its record says. Builds of the port that don't know it go by the records. |
| `rules/<type>.bin` | A battle type's own mission script (`deathmatch.bin`, `bombball.bin`, `domination.bin`, `capture.bin`; the level editor's `tb_mission.py` reads and writes them), in place of the one `battles` (or the base map) gives that type. 56 bytes to 256 KB. |
| `units/ST<NAME>.BIN` | Unit stats (`STCOMMANDO.BIN`, `STPIG.BIN` ...): each file replaces the one of the same name in the base map's unit stats; the others stay. A name the game does not have is left out (a line in the log). At most 64 KB each. |
| `loading.png` | The battle's loading picture, any size: scaled to 640 x 512 and shown in place of the base map's. |
| `music.mp3` | The battle's own music: an MP3 file (any bit rate, mono or stereo, 8 to 48 kHz), played over and over in place of the game's track (`music` is then not used). A file that is not an MP3 leaves the package out; one the decoder cannot read plays the game's track (a line in the log). Older builds of the port ignore it and play `music`. |

How the port does it (`runtime/cdrom.cpp`):

- **battles**: BATTLE SELECT's map table (MNU file 2; per map a list of records: most players, battle type, mission)
  is copied to the port's RAM (`MAPS_TABLE`) with records of the level's own (`maps_table`). The mission of a record
  picks the script: BUDDIES.DAT entry levels + 46 + mission (559 + mission).
- **crates**: the config bundle (the BIND whose first file is `TOYS.BIN`) is served with every `*_BT_*.BIN` recipe
  (the TOYS row's 25 choices) replaced: `u32 6`, then 6 `u16` pairs.
- **rules, units**: served in place of the battle's mission script and of the base map's unit stats BIND (the BIND
  whose first file is `STCOMMANDO.BIN` is map 0's, map n's is n entries after it).
- **loading.png**: made a 15-bit TIM (640 x 512, as the game's own) and given when the game loads its loading screen
  (SYS `8003C4E0`, the first 640 x 512 picture after BATTLE SELECT's START).
- **music**: the CD emulation decodes the level's channel of `TEAMBUDG.XA` instead of the one the game asked for.

Like the level, all of it is served from sectors past the end of the disc while the level is picked; nothing else
of the game changes. Online every player has the same package (its hash), so the same settings.

## How the port uses a package

1. **At start** the game reads every `.tbmap` in `maps/` next to it (`TB_MAPS`: another folder), sorted by file name.
   A package that fails a check above is left out with a line in the log (`cd: custom level ... left out: <why>`).
2. **BATTLE SELECT** lists them after the game's maps: the first package is file 48, the next 49 and so on. The
   name shows when the game's map-label letters have it (A D E F G H I L M N O P R S T U), else the base map's name.
3. **When one is picked**, the base map's entry in the game's copy of the BUDDIES.DAT index (in RAM:
   `0x800450E4`) points at sectors past the end of the disc, and the CD emulation serves the package's BIND
   from there. Its pictures go to the renderer. Nothing is written to the disc image.
4. **The launcher** (Maps page) lists the same folder: name, version, author, base map, battle types, level size,
   pictures; Add from file copies a package in as `<id>.tbmap` (replacing one with the same id), Remove deletes it,
   Play opens it against the computer, Edit opens it in the level editor.

## Online

- A package is known by the **FNV-1a 64-bit hash of the whole `.tbmap` file** (`tbmap::fnv`): two files are the same
  level only if they are byte-identical. Pictures are part of the file, so they are part of the hash.
- The host picks a custom level in the launcher's waiting room. Every player whose `maps/` lacks that hash asks the
  host for it (`P_PACKNEED`) and gets it in 1 KB chunks (`P_PACK`, through the match server's relay when needed); it
  is saved as `maps/<id>.tbmap`. Start waits until every player has it.
- During the session BATTLE SELECT offers that level alone, at file 48 and at the same sectors on every machine, so
  every game computes the same. Afterwards each machine has its own levels again.
- The disc check that decides who can play together does not include `maps/`: players with different custom levels
  meet in the same rooms.

## Making one

- **The level editor**: Save, then Export .tbmap (`tools/tb_tbmap.py <entry> <out.tbmap> --name ... --author ...`).
  It writes `level/`, takes the edited level (`mods/<entry>/`) and its `textures/`, and `base` = entry - 512. A level
  brought in with `--import` (the launcher's Edit) keeps its id, name and author, so the export replaces it.
- **By hand**: `python tools/tbmap_pack.py <folder> <file.tbmap>` (the port's tool) packs a folder holding `manifest.json`, `level/` or
  `level.bind`, and `textures/`, `rules/`, `units/`, `loading.png`; `--show <file.tbmap>` lists what one holds.
- Format 2 in the level editor: `battles` (Rules), `music` (Map info) and `crates` (Crates) in the level's `mods/<entry>/tbmap.json`, and its
  `rules/`, `units/`, `loading.png` and `music.mp3` next to it; Export puts them in the package, `--import` puts them
  back. Map info takes the MP3 (at most 24 MB) and stores it in the package as it is.

## Not yet

Room left for later formats (a game that knows an older format leaves newer packages out rather than misreading
them): maps bigger than 64 x 64 cells, music of the level's own (an audio file the port plays), new battle types, a
preview picture, units placed in battles, and custom logic.
