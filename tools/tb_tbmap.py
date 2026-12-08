#!/usr/bin/env python3
"""
tb_tbmap.py - export a level as a .tbmap package for the PC port (team-buddies-revival-pc).

A .tbmap is a zip with manifest.json and the level's files (level/<NAME>.TIM, TIM.BND, MDL.BND, .PLD, .PND, .CL2,
.PTH), plus optional textures/<hash>.png (see the port's docs/CUSTOM_LEVELS.md). The port reads it from its maps/
folder and offers it in BATTLE SELECT in place of a base map, at any size: no ISO to rebuild, no engine patch.

    python3 tools/tb_tbmap.py <entry> <out.tbmap> --name "Flat Quarry" --author Mattia [--id ...] [--version 1.0.0]
                              [--modes deathmatch,capture] [--description ...] [--textures DIR]

The level is the edited one (teambudd/mods/<entry>/) when there is one, else the game's (dat_estratto/bind/<entry>).
Its base map is the level's own BATTLE SELECT map: entry 512 + n is map n (0-45). Edits kept outside the level's
files (mission config: zone settings, crate recipes, team count, relations) and the engine patch's turret teams
do not travel in a package: export() lists them as warnings.
"""
import argparse
import json
import os
import re
import sys
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tb_paths import DATA, PORT_MAPS  # noqa: E402
BIND = os.path.join(DATA, "dat_estratto/bind")
MODS = os.path.join(DATA, "mods")
EXPORT = os.path.join(DATA, "export")
MODES = ("deathmatch", "bombball", "domination", "capture")
ORDER = (".TIM", "TIM.BND", "MDL.BND", ".PLD", ".PND", ".CL2", ".PTH")   # the order the game reads them in


def level_files(entry):
    """(folder, [file names in the game's order]) of the level as it is now (edited or not)"""
    mod = os.path.join(MODS, entry)
    folder = mod if os.path.isdir(mod) and any(f.endswith(".PND") for f in os.listdir(mod)) else os.path.join(BIND, entry)
    if not os.path.isdir(folder):
        raise ValueError(f"unknown level {entry}")
    names = os.listdir(folder)
    out = []
    for suffix in ORDER:
        hit = [n for n in names if n.upper().endswith(suffix) and (suffix.startswith(".") != (n.upper() in ("TIM.BND", "MDL.BND")))]
        if len(hit) != 1:
            raise ValueError(f"level {entry}: {len(hit)} files ending in {suffix}")
        out.append(hit[0])
    return folder, out


def slug(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s or "level"


def export(entry, out_path=None, name="", author="", version="1.0.0", mod_id="", modes=None, description="",
           textures=None):
    """Writes the package; returns {"ok", "path", "bytes", "warnings"}"""
    entry = str(entry).zfill(4)
    n = int(entry) - 512
    if not 0 <= n <= 45:
        raise ValueError(f"level {entry} is not one of the game's BATTLE SELECT maps (entries 0512-0557)")
    folder, files = level_files(entry)
    name = name.strip() or files[3].rsplit(".", 1)[0].title()
    author = author.strip() or "unknown"
    mod_id = mod_id.strip() or f"{slug(author)}.{slug(name)}"
    if not re.fullmatch(r"[a-z0-9._-]+", mod_id):
        raise ValueError("id: a-z 0-9 . - _ only")
    modes = [m for m in (modes or []) if m]
    for m in modes:
        if m not in MODES:
            raise ValueError(f"unknown mode {m} (one of {', '.join(MODES)})")
    manifest = {"format": 1, "id": mod_id, "version": version or "1.0.0", "name": name, "author": author,
                "description": description, "base": n}
    if modes:
        manifest["modes"] = modes
    warnings = []
    if folder.startswith(BIND):
        warnings.append("the level has no edits: the package is the game's own level")
    if os.path.exists(os.path.join(DATA, "estratto/ENG.BIN.orig")):
        warnings.append("turret teams (engine patch) are not in the PC port: placed turrets take the nearest base's team")
    out_path = out_path or os.path.join(EXPORT, mod_id + ".tbmap")
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    pics = 0
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))
        for f in files:
            z.write(os.path.join(folder, f), "level/" + f)
        if textures and os.path.isdir(textures):
            for f in sorted(os.listdir(textures)):
                if re.fullmatch(r"[0-9a-f]{16}\.png", f):
                    z.write(os.path.join(textures, f), "textures/" + f)
                    pics += 1
    if pics:
        warnings.append(f"{pics} texture pictures included")
    return {"ok": True, "path": out_path, "bytes": os.path.getsize(out_path), "manifest": manifest, "warnings": warnings}


def main(argv):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("entry")
    p.add_argument("out", nargs="?")
    p.add_argument("--name", default="")
    p.add_argument("--author", default="")
    p.add_argument("--id", default="")
    p.add_argument("--version", default="1.0.0")
    p.add_argument("--modes", default="")
    p.add_argument("--description", default="")
    p.add_argument("--textures")
    a = p.parse_args(argv[1:])
    r = export(a.entry, a.out, a.name, a.author, a.version, a.id, a.modes.split(","), a.description, a.textures)
    print(f"wrote {r['path']} ({r['bytes']} bytes)")
    for w in r["warnings"]:
        print("note:", w)


if __name__ == "__main__":
    main(sys.argv)
