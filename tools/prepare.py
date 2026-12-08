#!/usr/bin/env python3
"""
prepare.py - the editor's data from the files the PC port's game takes off the disc (TeamBuddies --editor-data DIR):
DIR/estratto/BUDDIES.DAT.orig and the game's code files. Unpacks BUDDIES.DAT (tb_extract.py) and draws each level's
terrain (render_ground.py), as tools/setup.py does from a disc image, without mkpsxiso. Idempotent: what is there is
kept. The launcher runs it before the editor, with TB_EDITOR_DATA=DIR; "PROGRESS n m what" lines say how far it got.

    TB_EDITOR_DATA=DIR python3 tools/prepare.py
"""
import glob
import os
import shutil
import subprocess
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tb_paths import ROOT, DATA  # noqa: E402

EST = os.path.join(DATA, "estratto")
DAT = os.path.join(EST, "BUDDIES.DAT")
ORIG = DAT + ".orig"
OUT = os.path.join(DATA, "dat_estratto")
GROUNDS = os.path.join(DATA, "grounds")


def progress(n, m, what):
    print(f"PROGRESS {n} {m} {what}", flush=True)


def main():
    if not os.path.exists(ORIG):
        sys.exit(f"no {ORIG}: run the game with --editor-data first")
    if not os.path.exists(DAT):   # the archive the editor repacks into (a copy: the .orig stays as the disc has it)
        try:
            os.link(ORIG, DAT + ".tmp")
        except OSError:
            shutil.copyfile(ORIG, DAT + ".tmp")
        os.replace(DAT + ".tmp", DAT)
    if not os.path.exists(os.path.join(OUT, "manifest.tsv")):
        progress(0, 1, "unpacking BUDDIES.DAT")
        subprocess.run([sys.executable, os.path.join(ROOT, "tools/tb_extract.py"), ORIG, OUT], check=True,
                       stdout=subprocess.DEVNULL)
    os.makedirs(GROUNDS, exist_ok=True)
    todo = []
    for folder in sorted(glob.glob(os.path.join(OUT, "bind/*"))):
        out = os.path.join(GROUNDS, os.path.basename(folder) + ".png")
        if glob.glob(os.path.join(folder, "*.PND")) and not os.path.exists(out):
            todo.append((folder, out))
    for i, (folder, out) in enumerate(todo):
        progress(i, len(todo), "drawing the terrain of level " + os.path.basename(folder))
        subprocess.run([sys.executable, os.path.join(ROOT, "tools/render_ground.py"), folder, out, "8"],
                       check=False, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    progress(1, 1, "ready")


if __name__ == "__main__":
    main()
