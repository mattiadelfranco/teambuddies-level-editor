# Patching the game (for players)

You only want to **play** Team Buddies with the engine fixes, not edit levels?
This takes one script and about a minute. You don't need the editor, mkpsxiso or
a compiler.

> **No patched ISO is shared, so please don't ask for one.** The disc image is
> copyrighted game data. The script below patches **your own dump**, and the
> original file is left untouched.

## What the patch changes

- **No more black screen with many units.** The unit pool goes from 9 to 24
  slots and the preload buffer from 20 to 64 entries. When a level asks for more
  than the engine can hold, the extra units are skipped and the game no longer
  crashes.
- **5 buddies per team** instead of 4 (the HUD still shows only 4 icons).
- **Team-owned turrets.** Only levels made with the editor use this. Vanilla
  levels are unaffected.
- **Team count always comes from the level.** This is needed for levels with
  more than 4 teams. Side effect: in multiplayer, the number of teams you pick
  in the menu no longer limits the teams in play.

## What you need

1. **Your own dump of Team Buddies (Europe), SCES-02986**, as `.bin` + `.cue`.
   Other regions are not supported yet.
   Got a `.chd`? Convert it first with
   `chdman extractcd -i "Team Buddies.chd" -o "Team Buddies.cue"`.
   `.pbp` and `.iso` files won't work.
2. **Python 3** (nothing else to install):
   - Windows: get it from [python.org](https://www.python.org/downloads/) and
     tick **"Add python.exe to PATH"** in the installer.
   - macOS: get it from [python.org](https://www.python.org/downloads/).
   - Linux: usually already installed (`python3 --version`).

## Steps

1. Download this repository: on the
   [GitHub page](https://github.com/mattiadelfranco/teambuddies-level-editor)
   click **Code → Download ZIP**, then unzip it anywhere.
2. Run the patcher:
   - **Windows:** open the `tools` folder and double-click `tb_easypatch.py`.
     When the window asks for the file, drag your `.cue` onto it and press
     **Enter**.
   - **macOS / Linux:** open a terminal in the unzipped folder and run
     ```bash
     python3 tools/tb_easypatch.py "/path/to/Team Buddies (Europe).cue"
     ```
3. When it says **Done!**, there are two new files next to your original:
   `... (TB patch).bin` and `... (TB patch).cue`.
4. Open the **`(TB patch).cue`** in your emulator (DuckStation, ePSXe, …) and
   start the game normally. Old savestates still contain the unpatched code, so
   boot from scratch.

## If something goes wrong

| Message | What it means |
|---|---|
| `not a raw 2352-byte/sector .bin image` | You picked a `.iso`, `.chd`, `.pbp`… Use a `.bin/.cue` dump. |
| `no PlayStation file system found` | For a multi-track dump, pick the `.cue` (or the *Track 1* `.bin`). |
| `not Team Buddies (Europe) SCES-02986` | Different region. Only the European version is supported. |
| `the game executables differ from the original disc` | The image was already modded or the dump is bad. Start from a clean dump. |
| `this image is already patched` | Nothing to do: that file already has the patch. |

## Custom levels

This patch only fixes the engine. To build or play **custom levels**, use the
level editor (see the [README](../README.md#quickstart)). Its ISO build applies
the same patch automatically.
