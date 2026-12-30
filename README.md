<p align="center"><img src="docs/images/banner.png" width="100%" alt="Team Buddies Online and its Level Editor"></p>

# Team Buddies Level Editor

OFFICIAL WEBSITE: https://www.tbonline.it

OFFICIAL DISCORD SERVER: https://discord.gg/WtsFn2d9ad

OFFICIAL FACEBOOK PAGE: https://www.facebook.com/teambuddiesonline

A browser-based level editor and modding toolchain for **Team Buddies**
(PSX, Psygnosis 2000, SCES-02986), built on a from-scratch reverse engineering
of the game's data formats.

Everything the campaign does turned out to be data-driven — no scripting engine,
no code injection needed for level edits. You edit, the toolchain repacks the
game archive and rebuilds the ISO, and the result runs in any PSX emulator.

> **Just want to play with the engine fixes** (no black screen with many units,
> 5 buddies per team)? You don't need the editor: follow the
> **[player patch guide](docs/PATCH_GUIDE.md)**. It's one script that patches
> your own dump.

## Features

- **Drag & drop editing** of every placeable element, in 3D or from above,
  on the real level's terrain:
  - spawn points + capture pads (the engine draws pads at runtime; the editor
    moves logic, painted tiles and tile animations together: a pad always has its
    picture and a picture always has its pad, also in maps saved before that)
  - units and creatures (the full 62-entry catalog with real names: buddies,
    animals, mission objectives, mech bosses, capture animals)
  - decorative objects (trees, benches, buildings — cloned with correct
    per-model parameters)
  - turrets and static objects (the full 188-entry STATICS catalog by name:
    every turret type, power-up trees/buildings, world bases…)
- **A grid** over the ground (G), in 3D and from above, counted from the middle of the map: things land on it, so every team
  can get the same distances
- **Symmetry**: what you place, move, delete, shape or paint on a part of the map is repeated on the others, mirrored or
  turned, in halves or in four; a map already begun can be made even from one of its parts
- **Your own textures** on the ground: any picture becomes a tile of the map, plain ground or lava, ice, mud...,
  with edges that blend in or straight ones. The PC port shows it at its full size, to everybody who plays the map
- **Team-owned turrets** via a tiny optional engine patch: place an auto turret,
  pick its team, and it defends that team's base (vanilla format has no team
  field — see below)
- **One-click ISO build**: repacks all modded levels into the archive (in-place
  when they fit, relocated with table fixups when they don't) and rebuilds a
  runnable ISO with mkpsxiso
- **Insertion, deletion and duplication** of records everywhere — the tools
  handle the section shifting and offset-table fixups the formats require
- Two turrets at every base with one click, teams assigned
- **Weapon workshop**, a page of its own that the game's launcher opens (Weapons), and the Crates section in another tab: make weapons of your own from the game's: build their model from simple shapes, put your pictures on them,
  choose what they fire and how it looks, what they do, their sound, icon and name, seen in a buddy's hands and tried in a battle with one click; for the PC game's HD graphics, in a map (its Crates page has them too) or in a set of the launcher
- **3D models of your own on the map**: bring in what you made in Blender or another 3D program (`.glb`, or `.obj` with its `.png`), as round
  and detailed as you like, put it down as a decoration or let an object of the map take its look; for the PC game's HD graphics

## Requirements

- Python 3 (no third-party packages needed)
- `git`, `cmake` and a C++ compiler (to build [mkpsxiso])
- **your own dump** of Team Buddies (Europe) (SCES-02986) as a `.bin` disc image. From the PC game's launcher (0.20 on) none is needed:
  the game gives the editor its own maps, drawings and numbers, and the maps are made for its HD graphics

> **No game data is included in this repository** — you must dump the disc you
> own. Other regional versions are untested.

## Quickstart

```bash
git clone https://github.com/mattiadelfranco/teambuddies-level-editor.git
cd teambuddies-level-editor
python3 tools/setup.py /path/to/TeamBuddies.bin   # extracts + builds everything
python3 tools/editor_server.py                     # then open the address it prints (its key opens it once)
```

`setup.py` is idempotent — every step is skipped if its output already exists.
It clones and builds mkpsxiso, extracts the disc, unpacks `BUDDIES.DAT`,
backs up the originals and renders the terrain of all 45 levels.

### Using the editor

1. Pick a level at the top. The buttons at the left are what you can change: **Teams**, **Crates**, **Things**
   (scenery, turrets, animals), **Paths** (their routes, and tunnels), **Ground**, **Rules**. **Map info** holds the name, music and picture;
   **Advanced** what a map works without.
2. Click anything on the map: its settings open beside it. Drag it to move it.
3. To add something, choose it at the left and click the map. While you place it the map has a yellow border and a bar
   says what it is; Esc, a right-click or **Stop** ends it.
4. Drag the disc at the bottom left (or the map with the right mouse button) to turn the view, drag the ground to move,
   use the wheel to zoom. **From above** shows the map flat. The **?** button lists every way, keys included.
5. The button beside **Save** says whether the map can be played, and what to put right.
6. **Save level** writes your edits to `teambudd/mods/<level>/` (the game's files are never modified).
7. **Build ISO** makes `teambudd/rebuild.bin`/`.cue`: load it in DuckStation or any emulator. After a build that
   relocates levels, restart the emulated game fully (don't just load a savestate).

### The team patch

The on-disc format has no team field for placed turrets, and the engine's
proximity-based assignment effectively always hands them to an AI team. The
optional patch (`tools/tb_patch_eng.py`, applied automatically at build time)
repurposes an unused field of the placement record as a forced team — ~38
instructions rewritten in place inside the engine overlay, no code cave needed.
`python3 tools/tb_patch_eng.py --revert` restores the vanilla binary.
Verified on real gameplay: a team-1 auto turret ignores you and fires at enemies.

## Generate a map

The editor's **Generate** section (from the PC port's launcher) has a whole map made for you, in one of two ways. **Random**: this
computer makes it from a seed, as calm or as crazy as you like, without any AI ([docs/LEVELGEN.md](docs/LEVELGEN.md#random-maps-in-the-editor)).
**With AI**: an AI invents it with you, in the look of the game's own,
with your Claude API key in the editor, or from Claude, ChatGPT and other AI apps, connected once. See [docs/AI.md](docs/AI.md).

## New levels in the game's style

`python3 tools/tb_levelgen.py --world snow --out snow.tbmap` designs a new level with the look, the shapes and the
rules of the game's own, learned from your disc: any world, Death Match, Domination, Capture or Bomb Ball. It can also
build a level from a short plan that you, or an AI assistant, write. See [docs/LEVELGEN.md](docs/LEVELGEN.md).

## Custom levels for the PC port (.tbmap)

The [PC port](https://github.com/mattiadelfranco/team-buddies-revival-pc) plays levels from `.tbmap` files, no ISO
to rebuild: **Export .tbmap** (or `tools/tb_tbmap.py <entry> <out.tbmap>`) packs the saved level with a name, an
author and its battle types. A `.tbmap` is a zip holding `manifest.json` (id, name, author, `base`: the game's map
it stands in for, entry 512 + base here; `modes`), the level's 7 files in `level/` (TIM, TIM.BND, MDL.BND, PLD, PND,
CL2, PTH) and optional `textures/<hash>.png` pictures. `tools/tb_tbmap.py --import <file.tbmap>` brings one back as
the edit of its base map, and the next export keeps its id, so it replaces the same package in the game.

The port's launcher runs this editor itself (its Editor page downloads a release with its own Python): there it only
makes a new custom map from one of the game's maps or changes a custom map, never the game's own files; see
[tools/README.md](tools/README.md). The whole format: [docs/TBMAP_FORMAT.md](docs/TBMAP_FORMAT.md).

## Repository layout

```
tools/          the toolchain (setup, extract/repack/rebuild, renderer,
                editor server + UI generator, engine patch) — see tools/README.md
docs/FORMATS.md the reverse-engineered formats: BUDDIES.DAT, BIND, PLD, PND,
                object catalogs, engine notes, the team patch
ghidra/scripts/ headless Ghidra helper scripts used during the reversing
ghidra/*.txt    decompiled excerpts of the functions that consume each format,
                kept for research/documentation purposes
teambudd/       (created by setup.py, not in the repo) your extracted game data,
                mods and build output
mkpsxiso/       (created by setup.py, not in the repo) ISO build tool
```

## How it works, briefly

`BUDDIES.DAT` is a sector-indexed archive of 1269 entries; levels are nested
"BIND" containers holding textures, models, placement data (PLD), terrain +
objects (PND), collision and AI paths. The PLD is a 17-section table (spawns,
placed units, their routes, power-ups…); the PND holds object instances, a static-objects
list, a heightmap and the textured tile grid with its animation queue. Catalogs
for everything live in config BINs inside the same archive (units, statics,
crate build recipes, localized names). Full details with struct layouts and the
engine functions that read them: **[docs/FORMATS.md](docs/FORMATS.md)**.

## Credits
This project borns as a stress-test to check the new Anthropic Fable5 LLM model skills about security analysis and reverse engineering.

Reverse engineering and tools by Mattia Del Franco, with AI assistance
(Claude). Built with [mkpsxiso] by Lameguy64 and [Ghidra].

Team Buddies is © Psygnosis/Sony. This project contains no game assets and is
not affiliated with or endorsed by the rights holders. Research material is
provided for interoperability and preservation purposes.

[mkpsxiso]: https://github.com/Lameguy64/mkpsxiso
[Ghidra]: https://ghidra-sre.org/
