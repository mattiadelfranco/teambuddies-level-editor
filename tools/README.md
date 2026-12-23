# Tools reference

Command-line reference for the toolchain. See the [repository README](../README.md)
for setup and the editor guide, and [docs/FORMATS.md](../docs/FORMATS.md) for the
reverse-engineered file formats.

All tools take paths relative to the repository root and expect the directory
layout produced by `setup.py`.

## setup.py — one-shot bootstrap

```
python3 tools/setup.py /path/to/TeamBuddies.bin
```

Builds mkpsxiso, extracts your disc image, unpacks `BUDDIES.DAT`, renders level
terrain. Idempotent: every step is skipped if its output already exists.

## editor_server.py — the level editor

```
python3 tools/editor_server.py        # then open http://localhost:8787
python3 tools/editor_server.py 8788   # optional custom port
```

Serves the editor web app from `web/` (plain ES modules, no build step) and
applies edits:

- `GET /api/levels`, `/api/catalogs`, `/api/level/<entry>` — level list, object
  catalogs and full parsed level data (mods-aware; parsing in `tb_level.py`)
- `POST /api/save` — writes the edited level into `teambudd/mods/<entry>/`
  (baseline = the existing mod if present, else a copy of the vanilla files;
  a no-op save is byte-identical — regression-tested on all 45 levels)
- `POST /api/build` — applies the ENG.BIN team patch, repacks every modded level
  into a fresh copy of the base `BUDDIES.DAT` (the expanded
  `BUDDIES.DAT.dev` from `tb_expand.py` if present, else vanilla) and updates
  the ISO. **Fast path**: when the layout is unchanged it patches
  `teambudd/rebuild.bin` in place (`tb_fastiso.py`, ~0.3 s, emulator savestates
  stay valid); otherwise it falls back to a full mkpsxiso rebuild and tells you
  to redo your savestate
- `GET /api/3d/<entry>` — meshes + textures for the editor's 3D view (parsed
  from the level's `MDL.BND`/`TIM.BND` via `tb_lod.py`, cached in memory)
- `GET /ground3d/<entry>.png` — native-res terrain render (64 px/tile,
  4096×4096, cached in `teambudd/grounds3d/`, invalidated by PND/TIM mtime)
- `GET /api/atlas/<entry>`, `GET /api/tileinfo/<entry>` — the level's texture
  atlas (4bpp cells + CLUTs) and per-cell usage info (dominant CLUT, tiles
  using each cell, animated-frame cells)
- `POST /api/import_cell` — copies one 64×64 atlas cell (pixels + CLUT) from
  another level's TIM into this level's modded TIM ("Import from another
  level" in the Ground section (Paint); the CLUT is reused if byte-identical, else
  appended — a level can only draw its own atlas, so cross-level art must be
  baked in first)

The app has synchronized **2D and 3D views** sharing one state store: real
level geometry (heightmap terrain + textured LOD models), orbit camera, exact
world-coordinate picking (Advanced, Show coordinates: a click on the ground copies
them), and the same editing operations in both views.

The page: `ui.js` is the sections and the bars, `card.js` the settings beside what is
selected, `placing.js` the placing of something new, `stage.js` what both views share
(`view3d.js`, `view2d.js`), `labels.js` the names on the map, `guide.js` the first map's
steps and the check of what is missing.

## tb_tbmap.py — export a level for the PC port

```
python3 tools/tb_tbmap.py 0518 --name "Flat Quarry" --author Mattia --modes deathmatch
```

Writes `teambudd/export/<id>.tbmap`: the level as it is now (the mod if there is one) as a custom level package
for [the PC port](https://github.com/mattiadelfranco/team-buddies-revival-pc) (its `docs/CUSTOM_LEVELS.md`): a
zip with `manifest.json` and the level's files. The port shows it in BATTLE SELECT in place of the level's own map,
at any size, without rebuilding the ISO and without the engine patch. The editor's **📦 Export .tbmap** button does
the same (`POST /api/export_tbmap`); with `TB_PORT_MAPS=<the game's maps folder>` set for the server, a copy goes
straight there. Mission settings kept outside the level's files (the story missions' crate recipes, team count) and the
engine patch's turret teams do not travel in a package.

## tb_levelgen.py — new levels in the game's style

Learns the style from the disc's levels, designs a level or builds a plan, checks it and writes a `.tbmap`:
[docs/LEVELGEN.md](../docs/LEVELGEN.md). The code is in `tools/levelgen/`.

## tb_ai.py, tb_mcp.py, tb_aichat.py — create with AI

The commands an AI designs a map with, the MCP server for AI apps and the box in the editor: [docs/AI.md](../docs/AI.md).

## For the PC port's launcher: prepare.py, package_release.py

The PC port's launcher downloads the editor (a release asset of this repository: `teambuddies-editor-<version>-<system>.zip`,
with its own Python 3.12, numpy and Pillow), has the game write the disc's files the editor reads
(`TeamBuddies --editor-data <dir>`, no mkpsxiso), runs `tools/prepare.py` (unpacks BUDDIES.DAT, draws the terrains)
and starts `editor_server.py` with `TB_EDITOR_DATA=<dir>` and `TB_PORT_MAPS=<the game's maps folder>`: Export .tbmap
writes there, Build ISO is hidden, `?level=0518` opens a level.

In the launcher the editor only changes custom maps; the game's own maps (`estratto/`, `dat_estratto/`) are only read.
Each time a map is opened the launcher empties a work folder and passes it as `TB_EDITOR_WORK` (edits go to
`<work>/mods/` instead of `<data>/mods/`, the terrain pictures of the edit to `<work>/grounds3d/`):

- **New custom map**: `tools/tb_tbmap.py --new <entry> --name <name> [--author <a>]` copies one of the game's levels
  into the work folder under a new id and exports it at once into `TB_PORT_MAPS`, so it is a custom map from the
  start. A BATTLE SELECT map stays itself. A story level or the tutorial becomes a battle map in place of Quarrelsome
  Quarry: the units the story places are taken out (battles never bring them in), at most 4 bases are kept (the
  tutorial's 11 crash the game) and it offers a Death Match for as many players as it has bases; `made_from` in its
  manifest names the level. The story's scripts belong to its missions, not to the level, so none come along.
- **Edit a custom map**: `tools/tb_tbmap.py --import <file.tbmap>` puts the package's level in the work folder as the
  edit of its base map (`mods/<entry>/`, with its manifest as `tbmap.json` and its texture pictures).

Both print the entry. The server then runs with `TB_EDITOR_WORK` and `TB_EDIT_LEVEL=<entry>`: the page shows that map
alone (no level list), **Save map** writes it and exports it into the game's maps folder under its own id (it replaces
the package), **Map settings** is the export dialog. Changes to any other level, and changes from a page of a map
opened earlier (`/api/config` gives each server a session, sent with every change), are refused.

```
python3 tools/package_release.py 0.1.1        # dist/: one zip per system + SHA256SUMS.txt
```

## tb_lod.py — parse .LOD models

```
python3 tools/tb_lod.py teambudd/dat_estratto/bind/0512/MDL.BND                   # list models
python3 tools/tb_lod.py teambudd/dat_estratto/bind/0512/MDL.BND BSE_WOODS.LOD out.obj
```

Parser for the reverse-engineered `.LOD` model format (see FORMATS.md): 15-slot
vertex-cache stream, tri/quad primitives with UVs, per-part TIM texture. Can
export Wavefront OBJ for inspection. Also decodes TIMs (`tim_to_png`).

## tb_extract.py — unpack BUDDIES.DAT

```
python3 tools/tb_extract.py teambudd/estratto/BUDDIES.DAT teambudd/dat_estratto
```

Extracts all 1269 entries (`raw/NNNN.bin`) and the contents of every BIND
container (`bind/NNNN/<original names>`), plus `manifest.tsv` used for repacking.

## tb_repack.py — repack one entry

```
python3 tools/tb_repack.py teambudd/estratto/BUDDIES.DAT teambudd/dat_estratto/manifest.tsv 512 teambudd/dat_estratto/bind/0512
```

Rebuilds a BIND from a folder and writes it back. Creates `BUDDIES.DAT.orig` on
first use. Round-trip verified byte-identical.

## tb_rebuild.py — apply all mods

```
python3 tools/tb_rebuild.py teambudd/estratto/BUDDIES.DAT.orig teambudd/mods teambudd/estratto/BUDDIES.DAT teambudd/dat_estratto/manifest.tsv
```

Starts from the vanilla archive and applies every level in `mods/`: in-place when
the rebuilt BIND fits its original slot, otherwise relocated to the end of the
archive with the sector table fixed up (including the off-by-one size-column
quirk, see FORMATS.md). Used by the editor's build step.

## tb_expand.py — expanded-slot dev archive (stable savestates)

```
python3 tools/tb_expand.py [--level-slack 64] [--slack 8]
```

Builds `teambudd/estratto/BUDDIES.DAT.dev` from the vanilla archive: every
entry is relocated with spare sectors after its slot (defaults: +128 KB for
level entries 512–559, +16 KB for everything else, plus automatic compensation
for the ~415 entries whose table size overshoots their physical slot). With
expanded slots the repack stays in-place on every build, so the DAT sector
table and the ISO layout never change — **emulator savestates made at the
level-select screen stay valid across builds**. Slack is filled with the bytes
that followed the entry in the vanilla archive, so any over-read behaves
exactly as on the original disc. Run once; redo your savestate once (the first
build after expanding changes the layout), then never again. Deterministic.

## tb_fastiso.py — in-place ISO patcher

```
python3 tools/tb_fastiso.py locate   teambudd/rebuild.bin BUDDIES.DAT
python3 tools/tb_fastiso.py patch    teambudd/rebuild.bin BUDDIES.DAT teambudd/estratto/BUDDIES.DAT
python3 tools/tb_fastiso.py selftest teambudd/rebuild.bin
```

Locates a file inside the 2352-byte/sector ISO via ISO9660 and rewrites only
the sectors whose user data changed, recomputing Mode2/Form1 EDC/ECC (verified
byte-identical to mkpsxiso's encoder on thousands of sectors). Requires the
file size to be unchanged; the editor's build step uses it automatically and
falls back to mkpsxiso when the layout changed. Patching happens on the same
inode, so an emulator with the image open picks up the new data on the next
savestate load — no restart needed (disable "preload image to RAM").

## tb_patch_eng.py — team field for placed objects

```
python3 tools/tb_patch_eng.py            # apply (idempotent, backs up ENG.BIN.orig)
python3 tools/tb_patch_eng.py --revert   # restore vanilla ENG.BIN
```

In-place MIPS patch to the engine overlay: repurposes the unused `f8` field of
PND extra-list records as a forced team (0 = vanilla behaviour). Applied
automatically by the editor's build step. Details in FORMATS.md.

## tb_easypatch.py — engine patch for players

```
python3 tools/tb_easypatch.py "Team Buddies (Europe).cue" [-o out.bin]
python3 tools/tb_easypatch.py            # interactive: asks for the file
```

Standalone: needs neither `setup.py` nor mkpsxiso. Checks the image is a clean
SCES-02986, copies it, and applies the same ENG/GAME/SYS patches as
`tb_patch_eng.py` straight inside the copy with `tb_fastiso` (17 sectors),
then writes a matching `.cue`. User guide: [docs/PATCH_GUIDE.md](../docs/PATCH_GUIDE.md).

## render_ground.py — render a level's terrain

```
python3 tools/render_ground.py teambudd/dat_estratto/bind/0512 out.png 8
```

Decodes the PND tile array against the level's TIM atlas and writes a top-down
PNG (scale = pixels per world unit / 8 per tile at scale 8).

## build_viewer.py / build_editor.py — standalone HTML (legacy)

```
python3 tools/build_viewer.py            # teambudd/viewer.html (read-only viewer)
python3 tools/build_editor.py            # teambudd/editor.html (legacy editor)
```

Self-contained HTML with all levels embedded — useful to browse levels without
running the server. The editing UI now lives in `web/` served by
`editor_server.py`; `build_editor.py` is kept as the legacy single-file editor.

## ghidra/scripts/ — headless Ghidra helpers

`DumpFuncs.java` (decompile functions containing given addresses),
`DumpAsm.java` / `DumpRange.java` (disassembly windows), `Diag.java`.

```
ghidra_12.1.2_PUBLIC/support/analyzeHeadless ghidra/proj TB -process ENG.BIN -noanalysis \
    -scriptPath ghidra/scripts -postScript DumpFuncs.java 0x800a8780
```
