#!/usr/bin/env python3
"""
Team Buddies - one-step engine patch for players.

Takes YOUR OWN dump of Team Buddies (Europe) (SCES-02986) and writes a patched
copy next to it, with the same engine patches the level editor applies at
build time (see tools/tb_patch_eng.py for the technical details):

  - 5 buddies per team instead of 4 (the HUD still shows 4 icons)
  - no more black screen when a level has many units: unit pool 9 -> 24,
    preload buffer 20 -> 64, spawner/allocator overflow guards
  - team field for placed turrets (only used by levels made with the editor)
  - team count always taken from the level config (needed for >4 teams;
    in multiplayer the number of teams picked in the menu no longer limits it)

Only Python 3 is needed: no mkpsxiso, no compiler, no extra packages. The
original file is never modified.

  python3 tools/tb_easypatch.py "Team Buddies (Europe).cue"
  python3 tools/tb_easypatch.py "Team Buddies (Europe).bin" -o patched.bin

Without arguments it asks for the file (you can drag it into the window).
"""
import argparse, os, re, shutil, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_fastiso as iso
import tb_patch_eng as eng

SUFFIX = " (TB patch)"


class Fail(Exception):
    pass


def resolve_input(path):
    """(bin del data track, testo della cue o None)"""
    if not os.path.isfile(path):
        raise Fail(f"file not found: {path}")
    if path.lower().endswith(".cue"):
        cue = open(path, encoding="latin-1").read()
        files = re.findall(r'^\s*FILE\s+"?(.+?)"?\s+BINARY\s*$', cue, re.M | re.I)
        if not files:
            raise Fail("no FILE ... BINARY line in the .cue")
        bin_path = os.path.join(os.path.dirname(path), files[0])
        if not os.path.isfile(bin_path):
            raise Fail(f"the .cue points to {files[0]}, which is not next to it")
        return bin_path, cue, files[0]
    return path, None, None


def check_disc(bin_path):
    if os.path.getsize(bin_path) % iso.RAW:
        raise Fail("this is not a raw 2352-byte/sector .bin image "
                   "(.iso/.chd/.pbp are not supported: convert to .bin/.cue first)")
    try:
        cnf = iso.read_file(bin_path, "SYSTEM.CNF")
    except (ValueError, FileNotFoundError):
        raise Fail("no PlayStation file system found: is this track 1 of the disc?")
    if b"SCES_029.86" not in cnf:
        raise Fail("this is not Team Buddies (Europe) SCES-02986 - "
                   "other versions are not supported")
    e = bytearray(iso.read_file(bin_path, "ENG.BIN"))
    g = bytearray(iso.read_file(bin_path, "GAME.BIN"))
    s = bytearray(iso.read_file(bin_path, "SYS.BIN"))
    st = eng.state(e)
    if st == "patched":
        raise Fail("this image is already patched")
    if st != "vanilla" or not eng._game_vanilla(g):
        raise Fail("the game executables differ from the original disc "
                   "(modified or bad dump?) - use a clean dump")
    return e, g, s


def write_cue(out_bin, cue, cue_bin_name):
    out_cue = os.path.splitext(out_bin)[0] + ".cue"
    name = os.path.basename(out_bin)
    if cue is None:
        text = (f'FILE "{name}" BINARY\n'
                "  TRACK 01 MODE2/2352\n"
                "    INDEX 01 00:00:00\n")
    else:
        # stessa cue (eventuali tracce audio restano sui file originali)
        text = re.sub(r'(^\s*FILE\s+)"?' + re.escape(cue_bin_name) + r'"?',
                      lambda m: f'{m.group(1)}"{name}"', cue, count=1, flags=re.M | re.I)
    with open(out_cue, "w", encoding="latin-1", newline="\n") as f:
        f.write(text)
    return out_cue


def run(src, out=None):
    bin_path, cue, cue_bin_name = resolve_input(src)
    print(f"disc image : {bin_path}")
    e, g, s = check_disc(bin_path)
    print("check      : Team Buddies (Europe), original executables - ok")

    if out is None:
        stem, ext = os.path.splitext(bin_path)
        out = stem + SUFFIX + ext
    if os.path.abspath(out) == os.path.abspath(bin_path):
        raise Fail("the output must be a different file from the original")
    if cue and os.path.dirname(os.path.abspath(out)) != os.path.dirname(os.path.abspath(bin_path)) \
            and len(re.findall(r'^\s*FILE\s', cue, re.M | re.I)) > 1:
        print("WARNING    : the .cue has more than one file (audio tracks): keep the "
              "patched .bin/.cue in the same folder as the original tracks")

    print(f"copying    : {out}")
    os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
    shutil.copyfile(bin_path, out)

    eng.patch_game_data(g)
    eng.patch_sys_data(s)
    new = {"ENG.BIN": eng.patch_eng_data(bytes(e)), "GAME.BIN": g, "SYS.BIN": s}
    for name, data in new.items():
        n = iso.patch_file(out, name, bytes(data))
        print(f"patched    : {name} ({n} sectors)")
        if iso.read_file(out, name) != bytes(data):
            raise Fail(f"verification failed on {name}")
    if eng.state(bytearray(iso.read_file(out, "ENG.BIN"))) != "patched":
        raise Fail("verification failed: ENG.BIN not recognised as patched")

    out_cue = write_cue(out, cue, cue_bin_name)
    print(f"cue sheet  : {out_cue}")
    print("\nDone! Load the .cue above in your emulator (DuckStation, ePSXe, ...).")
    print("Old savestates do not carry the patch: start the game from a cold boot.")


def main():
    ap = argparse.ArgumentParser(description="Apply the Team Buddies engine patch to your own disc image.")
    ap.add_argument("image", nargs="?", help="your Team Buddies (Europe) .cue or .bin")
    ap.add_argument("-o", "--output", help="patched .bin to write (default: next to the original)")
    a = ap.parse_args()
    interactive = a.image is None
    src = a.image
    if interactive:
        print(__doc__.split("\n\n")[0].strip() + "\n")
        src = input("Drag your Team Buddies .cue or .bin here and press Enter:\n> ").strip()
        src = src.strip('"').strip("'").replace("\\ ", " ")
    code = 0
    try:
        run(src, a.output)
    except Fail as ex:
        print(f"\nERROR: {ex}")
        code = 1
    if interactive:
        input("\nPress Enter to close.")
    sys.exit(code)


if __name__ == "__main__":
    main()
