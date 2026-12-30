#!/usr/bin/env python3
"""
tb_tbmap.py - export a level as a .tbmap package for the PC port (team-buddies-revival-pc).

A .tbmap is a zip with manifest.json and the level's files (level/<NAME>.TIM, TIM.BND, MDL.BND, .PLD, .PND, .CL2,
.PTH), plus optional textures/<hash>.png (see the port's docs/CUSTOM_LEVELS.md). The port reads it from its maps/
folder and offers it in BATTLE SELECT in place of a base map, at any size: no ISO to rebuild, no engine patch.

    python3 tools/tb_tbmap.py <entry> <out.tbmap> --name "Flat Quarry" --author Mattia [--id ...] [--version 1.0.0]
                              [--modes deathmatch,capture] [--description ...] [--textures DIR]
    python3 tools/tb_tbmap.py --import <file.tbmap>      (prints the entry it went to)

Format 2 (battles, crates, music, rules/, units/, loading.png, music.mp3, weapons.json, hd/) comes from the level's folder:
tbmap.json's "battles", "crates" and "music" keys and the files mods/<entry>/rules/<type>.bin, units/ST*.BIN,
loading.png, music.mp3 (the level's own battle music, played by the port in place of the game's track) and
weapons.json (the level's own weapon set, tb_weapons.py) and hd/ (its own HD models, tb_scene.py).

Import puts a package's level back into the editor as the edit of its base map (mods/<entry>/, with the package's
manifest as tbmap.json and its textures/): the next export keeps its id, name and author, so it replaces the same
package in the game. An edit of that entry from another package (or none) is kept as mods-kept/<entry>-<time>/; the
same package's edit is left as it is (work since the last export is not lost).

The level is the edited one (teambudd/mods/<entry>/) when there is one, else the game's (dat_estratto/bind/<entry>).
Its base map is the level's own BATTLE SELECT map: entry 512 + n is map n (0-45). Edits kept outside the level's
files (mission config: zone settings, crate recipes, team count) and the engine patch's turret teams
do not travel in a package: export() lists them as warnings.
"""
import argparse
import json
import os
import re
import shutil
import struct
import sys
import time
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_padart  # noqa: E402
import tb_pld  # noqa: E402
import tb_pictures  # noqa: E402
import tb_scene  # noqa: E402
import tb_shelf  # noqa: E402
import tb_weapons  # noqa: E402
import tb_toys  # noqa: E402
import tb_teams  # noqa: E402
from tb_paths import DATA, PORT_MAPS, MODS, CACHE, has_disc, level_entry  # noqa: E402
BIND = os.path.join(DATA, "dat_estratto/bind")
EXPORT = os.path.join(CACHE, "export")
MODES = ("deathmatch", "bombball", "domination", "capture")
MAX_SONG_BYTES = 24 << 20   # music.mp3, at most: room for the level in the port's 32 MB package (MAX_PACKAGE_BYTES)
# a package can come from anyone: no more is read from one than the port takes (its runtime/tbmap.h, tbmap.cpp unzip)
MAX_PACKAGE_BYTES = 32 << 20
MAX_ENTRY_BYTES = 32 << 20
MAX_TOTAL_BYTES = 64 << 20
MAX_ENTRIES = 4096
MAX_LEVEL_BYTES = 8 << 20
GRAPHICS = ("sd", "hd")   # what a map is made for: the original graphics or the HD ones; a manifest without it: "sd"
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


def pad_count(pld):
    """the pads (block 0) of a .PLD file"""
    with open(pld, "rb") as f:
        d = f.read()
    return struct.unpack_from("<I", d, struct.unpack_from("<I", d, 8)[0] + 8)[0]


def saved_manifest(entry):
    """the manifest of the package this level was imported from or last exported as ({} none)"""
    try:
        return json.load(open(os.path.join(MODS, str(entry).zfill(4), "tbmap.json"), encoding="utf-8"))
    except (OSError, ValueError):
        return {}


def look_of_new():
    """what a new map is made for until its author says: without a disc there are only the HD graphics"""
    return "sd" if has_disc() else "hd"


def graphics(man):
    """the graphics a manifest's map is made for, one of GRAPHICS"""
    return man.get("graphics") if man.get("graphics") in GRAPHICS else "sd"


def own_crates(entry):
    """the level's own crate recipes: 6 pairs [normal, mega], 12 with pads of 3 x 3 crates; None when BATTLE SELECT's
    TOYS row picks them"""
    man = saved_manifest(entry)
    return man.get("crates") if tb_toys.valid_pairs(man.get("crates"), pad_size(entry)) else None


def pad_size(entry):
    """how many crates wide the level's pads are, 2 or 3 (3: the port's manifest key "pad_size")"""
    man = saved_manifest(entry)
    return 3 if man.get("pad_size") == 3 and tb_toys.valid_pairs(man.get("crates"), 3) else 2


def big_crates(entry):
    """the 6 recipes of the piles only a pad of 3 x 3 crates has, kept while the level's pads are of 2 x 2; else None"""
    kept = saved_manifest(entry).get("big_crates")
    return kept if tb_toys.valid_pairs(kept) else None


def pad_ground(entry):
    """what was under each pad of 3 x 3 crates before it was one, by its first tile (editor_server._keep_ground)"""
    kept = saved_manifest(entry).get("pad_ground")
    keys = {"tiles", "moving", "heights", "small", "level"}
    return {t: k for t, k in kept.items() if t.isdigit() and int(t) < 120 * 120 and isinstance(k, dict) and keys <= set(k)
            and len(k["tiles"]) == 336 and len(k["heights"]) == 16} if isinstance(kept, dict) else {}


def check_crates(pairs, size, kept=None):
    """ValueError when the recipes are not those of pads of this size"""
    if size not in tb_toys.PILES:
        raise ValueError("pads are 2 or 3 crates wide")
    if pairs is None and size == 3:
        raise ValueError("pads of 3 x 3 crates need the map's own crate recipes")
    if pairs is not None and not tb_toys.valid_pairs(pairs, size):
        raise ValueError(f"crates: {tb_toys.PILES[size]} pairs [normal, mega] of toy numbers, 0 to 179")
    if kept is not None and not tb_toys.valid_pairs(kept):
        raise ValueError("bigCrates: 6 pairs [normal, mega] of toy numbers, 0 to 179")


def set_crates(entry, pairs, size=2, kept=None):
    """the level's own crate recipes into its tbmap.json (None: none of its own), with the size of the pads they are
    for; kept: those of the piles a 2 x 2 pad has no room for, for when the pads are 3 x 3 again"""
    check_crates(pairs, size, kept)
    settings(entry, {"crates": pairs, "pad_size": 3 if size == 3 else None, "big_crates": kept if size == 2 else None})


# a hidden crate's choice on the page: 0-9 as in the PLD's s2, OWN_TOY + n toy n, whatever crates build (the manifest's
# "hidden", one per s2 record: the toy, or -1 what the record says). In the PLD such a crate has HIDDEN_ELSE, what one
# crate builds: that is what a build of the port that doesn't know "hidden" puts there
OWN_TOY = 100
HIDDEN_ELSE = 2


def own_hidden(entry, s2):
    """s2 as the page has it: the crates with a toy of their own as OWN_TOY + toy"""
    own = saved_manifest(entry).get("hidden")
    if not isinstance(own, list):
        return s2
    return [[x, z, OWN_TOY + own[i] if i < len(own) and type(own[i]) is int and 0 <= own[i] < 180 else w]
            for i, (x, z, w) in enumerate(s2)]


def split_hidden(s2):
    """(s2 for the PLD, "hidden" for the manifest: None when no crate has a toy of its own) of the page's s2"""
    own = [w - OWN_TOY if OWN_TOY <= w < OWN_TOY + 180 else -1 for _, _, w in s2]
    return ([[x, z, HIDDEN_ELSE if own[i] >= 0 else w] for i, (x, z, w) in enumerate(s2)],
            own if any(t >= 0 for t in own) else None)


def open_package(path):
    """a .tbmap file as a ZipFile, refused when it is, or unpacks to, more than the port takes. What an entry says it
    unpacks to can be trusted here: ZipFile.read stops there"""
    if os.path.getsize(path) > MAX_PACKAGE_BYTES:
        raise ValueError(f"the package is bigger than {MAX_PACKAGE_BYTES >> 20} MB")
    z = zipfile.ZipFile(path)
    sizes = [i.file_size for i in z.infolist()]
    if len(sizes) > MAX_ENTRIES or max(sizes, default=0) > MAX_ENTRY_BYTES or sum(sizes) > MAX_TOTAL_BYTES:
        z.close()
        raise ValueError("the package holds too much: it is not one the game would read")
    return z


def package_id(path):
    """a .tbmap file's id ("" when it can't be read)"""
    try:
        with open_package(path) as z:
            return str(json.loads(z.read("manifest.json").decode("utf-8")).get("id", ""))
    except (OSError, ValueError, KeyError, AttributeError, RecursionError, zipfile.BadZipFile):
        return ""


def unbind(data):
    """a BIND's files: [(name, bytes)]"""
    if data[:4] != b"BIND":
        raise ValueError("level.bind is not a BIND")
    n, = struct.unpack_from("<I", data, 4)
    if n != len(ORDER) or len(data) < 8 + 40 * n:
        raise ValueError(f"level.bind does not hold the {len(ORDER)} files of a level")
    out = []
    for i in range(n):
        name = data[8 + 40 * i:8 + 40 * i + 32].split(b"\0", 1)[0].decode("ascii", "replace")
        at, size = struct.unpack_from("<II", data, 8 + 40 * i + 32)
        if at + size > len(data):
            raise ValueError("level.bind is damaged")
        out.append((name, data[at:at + size]))
    return out


def import_(path):
    """the package's level as the edit of its base map; returns {"entry", "manifest", "kept"}"""
    with open_package(path) as z:
        manifest = json.loads(z.read("manifest.json").decode("utf-8"))
        if not isinstance(manifest, dict):
            raise ValueError("the package's manifest.json is not an object")
        base = manifest.get("base")
        if not isinstance(base, int) or not 0 <= base <= 45:
            raise ValueError("the package names no base map (0-45)")
        names = z.namelist()
        if "level.bind" in names:
            files = unbind(z.read("level.bind"))
        else:
            files = [(n.split("/", 1)[1], z.read(n)) for n in names
                     if n.startswith("level/") and n.count("/") == 1 and not n.endswith("/")]
        pics = [(n.split("/", 1)[1], z.read(n)) for n in names if re.fullmatch(r"textures/[0-9a-f]{16}\.png", n)]
        # format 2: the battles' rules, the unit stats and the loading picture travel with the level
        extra = [(n, z.read(n)) for n in names
                 if re.fullmatch(r"(rules/[a-z]+\.bin|units/[A-Za-z0-9_]+\.BIN|loading\.png|music\.mp3|weapons\.json)", n)]
        extra += tb_scene.of_package(z)
    for f, _ in files:
        if not re.fullmatch(r"[A-Za-z0-9_.-]{1,31}", f):
            raise ValueError(f"unexpected file in the package: {f}")
        if f.startswith(".") or not f.upper().endswith(ORDER):
            raise ValueError(f"the package's level has a file the game does not read: {f}")
    if len(files) != len(ORDER) or len({f.upper() for f, _ in files}) != len(ORDER):
        raise ValueError(f"the package's level is not the {len(ORDER)} files of a level")
    if sum(len(b) for _, b in files) > MAX_LEVEL_BYTES:
        raise ValueError(f"the package's level is bigger than {MAX_LEVEL_BYTES >> 20} MB")
    entry = f"{512 + base:04d}"
    dst = os.path.join(MODS, entry)
    kept = ""
    if os.path.isdir(dst):
        if saved_manifest(entry).get("id") == manifest.get("id"):
            tb_padart.settle_folder(BIND, dst, entry)
            return {"entry": entry, "manifest": manifest, "kept": ""}   # this package's own edit: left as it is
        kept = os.path.join(CACHE, "mods-kept", entry + "-" + time.strftime("%Y%m%d-%H%M%S"))
        os.makedirs(os.path.dirname(kept), exist_ok=True)
        os.replace(dst, kept)
    os.makedirs(os.path.join(dst, "textures") if pics else dst, exist_ok=True)
    for f, b in files:
        open(os.path.join(dst, f), "wb").write(b)
    for f, b in pics:
        open(os.path.join(dst, "textures", f), "wb").write(b)
    for n, b in extra:
        os.makedirs(os.path.dirname(os.path.join(dst, n)), exist_ok=True)
        open(os.path.join(dst, n), "wb").write(b)
    json.dump(manifest, open(os.path.join(dst, "tbmap.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    level_files(entry)   # the 7 files the game reads are all there
    tb_padart.settle_folder(BIND, dst, entry)   # a map made before pads and their picture were kept together
    if isinstance(manifest.get("zones"), list):   # its crate zones' settings back into the edit's LEVELS.BIN
        import editor_server
        editor_server.apply_zonecfg(int(entry) - 512, [list(map(int, r)) for r in manifest["zones"]])
    if isinstance(manifest.get("powerups"), list):   # and its timed power-ups
        import editor_server
        editor_server.apply_powerups(int(entry) - 512, manifest["powerups"])
    return {"entry": entry, "manifest": manifest, "kept": kept}


def slug(s):
    s = re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
    return s or "level"


def edit_folder(entry):
    """the level's edit (mods/<entry>/), made from the game's files when there is none yet"""
    entry = level_entry(entry)
    dst = os.path.join(MODS, entry)
    if not (os.path.isdir(dst) and any(f.endswith(".PND") for f in os.listdir(dst))):
        if os.path.exists(dst):
            shutil.rmtree(dst)
        shutil.copytree(os.path.join(BIND, entry), dst)
    return dst


def is_mp3(b):
    """an ID3 tag or an MPEG audio frame first, what the port takes as music.mp3"""
    return (len(b) > 10 and b[:3] == b"ID3") or (len(b) > 4 and b[0] == 0xFF and (b[1] & 0xE0) == 0xE0)


def has_song(entry):
    return os.path.exists(os.path.join(MODS, str(entry).zfill(4), "music.mp3"))


def has_picture(entry):
    return os.path.exists(os.path.join(MODS, str(entry).zfill(4), "loading.png"))


def settings(entry, s, loading=None, loading_clear=False, song=None, song_clear=False):
    """Format 2's settings of the level from the page: "battles", "crates" and "music" as given (empty or
    None: the base map's, the key goes; not given: left as it is) into its tbmap.json, loading.png (PNG bytes; loading_clear: none) and
    music.mp3 (MP3 bytes; song_clear: none)"""
    if "graphics" in s and s["graphics"] not in GRAPHICS:
        raise ValueError(f"graphics: one of {', '.join(GRAPHICS)}")
    dst = edit_folder(entry)
    man = saved_manifest(entry)
    if "graphics" in s:
        man["graphics"] = s["graphics"]
        man.pop("new", None)
        man.pop("empty", None)
    for key in ("battles", "crates", "pad_size", "big_crates", "pad_ground", "music", "hidden"):
        if key not in s:
            continue
        v = s[key]
        if v in (None, [], {}, ""):
            man.pop(key, None)
        else:
            man[key] = v
    json.dump(man, open(os.path.join(dst, "tbmap.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    png = os.path.join(dst, "loading.png")
    if loading:
        if loading[:8] != b"\x89PNG\r\n\x1a\n":
            raise ValueError("the loading picture must be a PNG")
        open(png, "wb").write(loading)
    elif loading_clear and os.path.exists(png):
        os.remove(png)
    mp3 = os.path.join(dst, "music.mp3")
    if song:
        if not is_mp3(song):
            raise ValueError("the music must be an MP3 file")
        if len(song) > MAX_SONG_BYTES:
            raise ValueError(f"the music is {len(song) >> 20} MB: at most {MAX_SONG_BYTES >> 20} MB (the package's limit is 32 MB)")
        open(mp3, "wb").write(song)
    elif song_clear and os.path.exists(mp3):
        os.remove(mp3)


def export(entry, out_path=None, name="", author="", version="", mod_id="", modes=None, description="",
           textures=None):
    """Writes the package; returns {"ok", "path", "bytes", "warnings"}"""
    entry = level_entry(entry)
    n = int(entry) - 512
    if not 0 <= n <= 45:
        raise ValueError(f"level {entry} is not one of the game's BATTLE SELECT maps (entries 0512-0557)")
    folder, files = level_files(entry)
    if not folder.startswith(BIND):   # every pad with its picture in the package, also an edit saved before that was so
        tb_padart.settle_folder(BIND, folder, entry)
    saved = saved_manifest(entry) if not folder.startswith(BIND) else {}   # imported or exported before: same package
    name = name.strip() or saved.get("name", "") or files[3].rsplit(".", 1)[0].title()
    author = author.strip() or saved.get("author", "")
    mod_id = mod_id.strip() or saved.get("id", "")
    description = description or saved.get("description", "")
    version = version or saved.get("version", "")
    modes = modes if [m for m in (modes or []) if m] else saved.get("modes", [])
    if textures is None and os.path.isdir(os.path.join(folder, "textures")):
        textures = os.path.join(folder, "textures")
    author = author.strip() or "unknown"
    mod_id = mod_id.strip() or f"{slug(author)}.{slug(name)}"
    if not re.fullmatch(r"[a-z0-9._-]+", mod_id):
        raise ValueError("id: a-z 0-9 . - _ only")
    modes = [m for m in (modes or []) if m]
    for m in modes:
        if m not in MODES:
            raise ValueError(f"unknown mode {m} (one of {', '.join(MODES)})")
    manifest = {"format": 1, "id": mod_id, "version": version or "1.0.0", "name": name, "author": author,
                "description": description, "base": n, "graphics": graphics(saved)}
    if modes:
        manifest["modes"] = modes
    # format 2 (the port's docs/TBMAP_FORMAT.md): battles, crates and music from the level's tbmap.json (edited by
    # hand or kept from an imported package); rules/, units/ and loading.png from the level's folder
    for key in ("battles", "crates", "pad_size", "big_crates", "pad_ground", "music", "starts", "buddies", "hidden"):
        if key in saved:
            manifest[key] = saved[key]
            manifest["format"] = 2
    zones = zone_rows(entry) if not folder.startswith(BIND) else None
    if zones is not None:   # format 2: the crate zones' own settings (the base map's LEVELS.BIN row block)
        manifest["zones"] = zones
        manifest["format"] = 2
    pups = powerup_rows(entry) if not folder.startswith(BIND) else None
    if pups is not None:   # format 2: the timed power-ups' timers, one per point of the level's PLD block 12
        manifest["powerups"] = pups
        manifest["format"] = 2
    if tb_pictures.of_manifest(folder, saved):   # its maker's own ground pictures: what the page and the game know of each
        manifest[tb_pictures.KEY] = tb_pictures.of_manifest(folder, saved)
    if isinstance(saved.get("made_from"), int):   # the game's level it was made from (a story level: not its base)
        manifest["made_from"] = saved["made_from"]
    if not folder.startswith(BIND):   # as many players as the level has pads
        pads = pad_count(os.path.join(folder, files[3]))
        had = manifest.get("battles")
        tb_teams.set_count(manifest, n, pads)
        if manifest.get("battles") != had:
            manifest["format"] = 2
    if "battles" in manifest:
        manifest.pop("modes", None)
    extra = []
    if not folder.startswith(BIND):
        for sub, pat in (("rules", r"(deathmatch|bombball|domination|capture)\.bin"), ("units", r"ST[A-Z0-9_]+\.BIN")):
            d = os.path.join(folder, sub)
            if os.path.isdir(d):
                extra += [(sub + "/" + f, os.path.join(d, f)) for f in sorted(os.listdir(d)) if re.fullmatch(pat, f)]
        if os.path.exists(os.path.join(folder, "loading.png")):
            extra.append(("loading.png", os.path.join(folder, "loading.png")))
        if os.path.exists(os.path.join(folder, "music.mp3")):   # its own battle music (stored: an MP3 does not deflate)
            extra.append(("music.mp3", os.path.join(folder, "music.mp3")))
        if tb_weapons.level_set(folder):   # its own weapon set (the port's docs/TBWEAPONS_FORMAT.md)
            extra.append(("weapons.json", os.path.join(folder, "weapons.json")))
        extra += tb_scene.for_package(folder)   # its own HD models
    if extra:
        manifest["format"] = 2
    warnings = []
    if folder.startswith(BIND):
        warnings.append("the level has no edits: the package is the game's own level")
    else:
        unseen = tb_padart.without_picture(BIND, folder, entry)
        if unseen:
            warnings.append(f"pads {', '.join(map(str, unseen))} can't be seen in the game: the level's textures have no "
                            "free cell for their picture (free one in the Palette)")
    if os.path.exists(os.path.join(DATA, "estratto/ENG.BIN.orig")):
        warnings.append("turret teams (engine patch) are not in the PC port: placed turrets take the nearest base's team")
    out_path = out_path or os.path.join(EXPORT, mod_id + ".tbmap")
    os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
    pics = 0
    with zipfile.ZipFile(out_path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, indent=2, ensure_ascii=False))
        for f in files:
            z.write(os.path.join(folder, f), "level/" + f)
        for arc, path in extra:
            z.write(path, arc, zipfile.ZIP_STORED if arc == "music.mp3" else zipfile.ZIP_DEFLATED)
        if textures and os.path.isdir(textures):
            for f in sorted(os.listdir(textures)):
                if re.fullmatch(r"[0-9a-f]{16}\.png", f):
                    z.write(os.path.join(textures, f), "textures/" + f)
                    pics += 1
    if pics:
        warnings.append(f"{pics} texture pictures included")
    if any(arc == "weapons.json" for arc, _ in extra):
        warnings.append("its own weapons (weapons.json) included")
    if any(arc == "music.mp3" for arc, _ in extra):
        warnings.append("its own music (music.mp3) included")
    models = sum(arc.endswith(tb_scene.MODEL) for arc, _ in extra)
    if models:
        warnings.append(f"{models} HD models of its own included")
    if os.path.getsize(out_path) > 32 << 20:
        warnings.append("the package is over 32 MB: the PC port leaves it out (a smaller music.mp3, fewer pictures or HD models)")
    if not folder.startswith(BIND):   # the next export (and the launcher's Edit) knows it as this package
        json.dump(manifest, open(os.path.join(folder, "tbmap.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    return {"ok": True, "path": out_path, "bytes": os.path.getsize(out_path), "manifest": manifest, "warnings": warnings}


def _levels_rows(path, mission):
    """the crate zones' settings of a mission (= BATTLE SELECT map) in a LEVELS.BIN: its rows of 10 ints"""
    lv = open(path, "rb").read()
    nrec = struct.unpack_from("<H", lv, 0)[0]
    tab = 4 + nrec * 0x80
    n1, n2 = struct.unpack_from("<II", lv, tab)
    t3 = tab + 12 + n1 * 28 + n2 * 4
    cnt, start = struct.unpack_from("<II", lv, 4 + mission * 0x80 + 0x74)
    return [list(struct.unpack_from("<4I2i4I", lv, t3 + (start + k) * 40)) for k in range(min(cnt, 255))]


def zone_rows(entry):
    """the level's own crate zone settings ("zones" in the manifest): the rows of LEVELS.BIN for its map when the edit
    changed them, else None (the base map's)"""
    n = int(entry) - 512
    mod = os.path.join(MODS, "0955", "LEVELS.BIN")
    if not os.path.exists(mod):
        return None
    rows = _levels_rows(mod, n)
    return rows if rows != _levels_rows(os.path.join(BIND, "0955", "LEVELS.BIN"), n) else None


def powerup_rows(entry):
    """the level's own power-up timers ("powerups" in the manifest) when the edit changed them, else None"""
    n = int(entry) - 512
    mod = os.path.join(MODS, "0955", "LEVELS.BIN")
    if not os.path.exists(mod):
        return None
    rows = tb_pld.timers(open(mod, "rb").read(), n)
    return rows if rows != tb_pld.timers(open(os.path.join(BIND, "0955", "LEVELS.BIN"), "rb").read(), n) else None


def free_id(want, folder):
    """want, or want-2, want-3...: an id no package in folder has yet"""
    taken = set()
    if folder and os.path.isdir(folder):
        for f in os.listdir(folder):
            if f.lower().endswith(".tbmap"):
                try:
                    taken.add(package_id(os.path.join(folder, f)))
                except Exception:
                    pass
    mod_id, k = want, 1
    while mod_id in taken:
        k += 1
        mod_id = f"{want}-{k}"
    return mod_id


# The game's levels (entry 512 + n): the BATTLE SELECT maps, and the story's levels and the tutorial, which a new
# custom map can also start from (entry 545 is empty, 33 is the lobby).
BATTLE_MAPS = (0, 6, 8, 11, 17, 21, 25, 31, 34, 35, 36, 37, 38, 39, 40, 41, 42, 43, 44, 45)
STORY_LEVELS = (1, 2, 3, 4, 5, 7, 9, 10, 12, 13, 14, 15, 16, 18, 19, 20, 22, 23, 24, 26, 27, 28, 29, 30, 32)
STORY_BASE = 6          # a story level stands in for Quarrelsome Quarry: a Death Match map for 4
MAX_PADS = 4            # the bases a battle uses (the tutorial's 11 crash the game)


def _bind_names(entry):
    """the level's 7 files in the game's order (TIM, TIM.BND, MDL.BND, PLD, PND, CL2, PTH): the game reads them by
    their place in the BIND, the names are labels"""
    return level_files(str(entry).zfill(4))[1] if os.path.isdir(os.path.join(BIND, str(entry).zfill(4))) else []


def for_battles(folder):
    """A story level made a battle map, in place: the units the story places (PLD block 6: battles never bring them
    in) taken out, and at most MAX_PADS bases (block 0). Returns the number of bases."""
    pld_path = next(os.path.join(folder, f) for f in os.listdir(folder) if f.upper().endswith(".PLD"))
    d = bytearray(open(pld_path, "rb").read())
    offs = list(struct.unpack_from("<17I", d, 8))

    def replace(block, old_size, payload):
        o = offs[block] + 8
        delta = len(payload) - old_size
        d[o:o + old_size] = payload
        if delta:
            for k in range(17):
                if offs[k] > offs[block]:
                    offs[k] += delta
            struct.pack_into("<17I", d, 8, *offs)

    o0 = offs[0] + 8
    n0 = struct.unpack_from("<I", d, o0)[0]
    pads = min(n0, MAX_PADS)
    if pads != n0:
        replace(0, 4 + n0 * 8, struct.pack("<I", pads) + bytes(d[o0 + 4:o0 + 4 + pads * 8]))
    o6 = offs[6] + 8
    n6, extra = struct.unpack_from("<2H", d, o6)
    if n6:
        replace(6, 4 + n6 * 8, struct.pack("<2H", 0, extra))
    open(pld_path, "wb").write(d)
    return pads


def _made(r, entry, look, **more):
    """a new map's result: the level the editor opens and, when no graphics were given, the mark that the page asks
    (more: other marks with it)"""
    r["entry"] = entry
    tb_shelf.not_given(saved_manifest(entry)["id"])
    if not look:
        path = os.path.join(MODS, entry, "tbmap.json")
        json.dump(dict(saved_manifest(entry), new=True, **more), open(path, "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    return r


def new(entry, name="", author="", out_dir=None, look=""):
    """A new custom map from one of the game's levels: a copy of it (the game's files stay as they are) under a new
    id, exported at once as a package into out_dir (the port's maps folder) so the launcher lists it. A BATTLE SELECT
    map stays itself; a story level or the tutorial becomes a Death Match map for as many players as it has bases
    (2-4) in place of Quarrelsome Quarry, without the story's units (its scripts belong to the story's missions, not
    to the level). look: the graphics it is made for ("": the editor asks). Returns export()'s result."""
    entry = str(entry).zfill(4)
    n = int(entry) - 512
    if n not in BATTLE_MAPS + STORY_LEVELS:
        raise ValueError(f"level {entry} is not one of the game's maps")
    out_dir = out_dir or PORT_MAPS or EXPORT
    author = author.strip() or "unknown"
    src_name = level_files(entry)[1][3].rsplit(".", 1)[0].title()
    name = name.strip() or src_name + " custom"
    mod_id = free_id(f"{slug(author)}.{slug(name)}", out_dir)
    man = {"id": mod_id, "name": name, "author": author, "version": "1.0.0", "base": n, "graphics": look or look_of_new()}
    if n in BATTLE_MAPS:
        base = entry
        dst = os.path.join(MODS, base)
        if os.path.exists(dst):
            shutil.rmtree(dst)   # this folder holds one map: a new one starts from the game's files
        edit_folder(base)
    else:
        base = f"{512 + STORY_BASE:04d}"
        dst = os.path.join(MODS, base)
        if os.path.exists(dst):
            shutil.rmtree(dst)
        os.makedirs(dst)
        for src, to in zip(_bind_names(entry), _bind_names(base)):   # in the base's place, file by file
            shutil.copyfile(os.path.join(BIND, entry, src), os.path.join(dst, to))
        pads = for_battles(dst)
        man.update(base=STORY_BASE, battles=[{"type": "deathmatch", "players": max(2, pads)}], made_from=n)
    json.dump(man, open(os.path.join(dst, "tbmap.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    r = export(base, os.path.join(out_dir, mod_id + ".tbmap"), name, author, "1.0.0", mod_id)
    return _made(r, base, look)   # the base map's entry, where the map is


EMPTY_BASE = 6   # an empty map is Quarrelsome Quarry made bare: a Death Match map for 4, its 4 pads and bases kept


# a corner's crate zone (docs/FORMATS.md, "Crate zones"): 4 red crates at once and then one every 90 ticks up to 5, and the
# blue ones of the corners of the map it is made from
CORNER_ZONE = [4, 0, 0, 900, -30, -30, 90, 900, 5, 2]


def _spread(folder, disc, n):
    """The bare 64 x 64 level in folder made n tiles a side, in place: what stands within 24 tiles of an edge keeps its
    distance from it (each base with its pad, flag and posts in its own corner), the rest stays round the middle. The
    crates of the 64 fall in the middle, too far off now: every corner has a zone of its own as well. disc: the game's own level, which the pads' picture is read from"""
    import editor_server
    more = n - 64

    def far(t):                                # tiles, from the west or the north edge
        return t + (0 if t < 24 else more if t > 40 else more // 2)

    def west(v):                               # a .PLD's: 512 a tile, from the middle
        return max(-32768, min(32767, round((far(32 + v / 512) - n / 2) * 512)))

    def read(where, ext):
        path = next(os.path.join(where, f) for f in sorted(os.listdir(where)) if f.upper().endswith(ext))
        with open(path, "rb") as f:
            return path, bytearray(f.read())

    pld_path, pld = read(folder, ".PLD")
    middle = [(v // 128 + more) * 2 * n + v % 128 + more for v in editor_server._parse_s3(pld, tb_pld.offsets(pld)[:17])[0][0]]
    ends = (range(10, 16), range(2 * n - 16, 2 * n - 10))       # half-tiles: 3 x 3 tiles, 5 from the edges
    zones = [middle] + [[z * 2 * n + x for z in zs for x in xs] for zs in ends for xs in ends]
    sec = struct.pack("<I", len(zones)) + b"".join(
        struct.pack(f"<I{len(z)}H", len(z), *z) + b"\0\0" * (len(z) & 1) for z in zones)
    tb_pld.replace(pld, 3, sec)
    tb_pld.replace(pld, 16, bytes(4))          # the routes of units that are not there
    for k, (size, at) in {0: (8, (0, 2)), **{k: v[:2] for k, v in tb_pld.POINTS.items()}}.items():
        o = tb_pld.offsets(pld)[k] + 8
        for r in range(len(tb_pld._records(tb_pld.section(pld, k), size))):
            for a in at[:2]:
                struct.pack_into("<h", pld, o + 4 + r * size + a, west(struct.unpack_from("<h", pld, o + 4 + r * size + a)[0]))

    pnd_path, was = read(folder, ".PND")
    names, things = struct.unpack_from("<2H", was, 4)
    o = 12 + names * 32
    pnd = was[:8] + struct.pack("<2H", n + 1, n + 1) + was[12:o]
    for r in range(things):
        rec = was[o + r * 20:o + r * 20 + 20]
        x, z = (struct.unpack_from("<h", rec, a)[0] / 8 for a in (4, 8))
        struct.pack_into("<h", rec, 4, round(far(x) * 8))
        struct.pack_into("<h", rec, 8, round((n - far(64 - z)) * 8))
        pnd += rec
    pads = {t + q for t in tb_padart.pad_tiles(read(folder, ".PLD")[1]) for q in tb_padart.QUAD}
    tiles = tb_padart.tiles_offset(was)
    plain = next(i for i in range(4096) if i not in pads)
    pnd += struct.pack("<H", 0)                # turrets and vehicles
    pnd += was[tiles - 2:tiles] * ((n + 1) * (n + 1)) + was[tiles + plain * 28:tiles + plain * 28 + 28] * (n * n)
    pnd += bytes(4 * n * n) + struct.pack("<hH", 0, 0)          # what the ground does; the moving pictures
    tb_padart.settle_pads(pnd, pld, tb_padart.PadArt(read(disc, ".PND")[1], read(disc, ".PLD")[1]), side=n)

    pth_path, pth = read(folder, ".PTH")
    for path, data in ((pld_path, pld), (pnd_path, pnd), (pth_path, bytes(4 * n * n) + pth[128 * 128:])):
        with open(path, "wb") as f:
            f.write(data)


def resize_empty(entry, n):
    """The size chosen in the page for an empty map just made (its mark "empty"), before anything is on it"""
    import editor_server
    from levelgen.size import SIZES
    if n not in SIZES:
        raise ValueError(f"a map is {SIZES[0]} to {SIZES[-1]} tiles a side, in steps of 8, not {n!r}")
    entry = str(entry).zfill(4)
    if not saved_manifest(entry).get("empty"):
        raise ValueError("only an empty map just made can change its size")
    dst = os.path.join(MODS, entry)
    pnd = next(os.path.join(dst, f) for f in os.listdir(dst) if f.upper().endswith(".PND"))
    with open(pnd, "rb") as f:
        side = tb_padart.side_of(f.read(12))
    if side == n:
        return
    if side != 64:
        raise ValueError("this map has its size already")
    _spread(dst, os.path.join(BIND, entry), n)
    n = int(entry) - 512
    middle = _levels_rows(os.path.join(BIND, "0955", "LEVELS.BIN"), n)[0]
    editor_server.apply_zonecfg(n, [middle] + [CORNER_ZONE] * 4)


def new_empty(name="", author="", out_dir=None, look=""):
    """A new custom map to make from nothing: Quarrelsome Quarry's level with its ground flat and all of one plain
    tile, and nothing on it but its 4 pads, their bases and flags and its crate zones (the teams need them). Exported
    at once like new(); returns export()'s result."""
    import base64
    from collections import Counter
    import editor_server
    import tb_level
    entry = f"{512 + EMPTY_BASE:04d}"
    dst = os.path.join(MODS, entry)
    if os.path.exists(dst):
        shutil.rmtree(dst)
    edit_folder(entry)
    lvl = tb_level.parse_level(entry)
    hm = struct.unpack("<%dh" % (65 * 65), base64.b64decode(lvl["hm"]))
    tiles = bytearray(base64.b64decode(lvl["tiles"]))
    # the pads' pictures stay (what a player sees of them); every other tile becomes the level's most common still tile (its grass)
    keep = set()
    pld = open(os.path.join(dst, level_files(entry)[1][3]), "rb").read()
    for t in tb_padart.pad_tiles(pld):
        keep |= {t + q for q in tb_padart.QUAD}
    anim = set(lvl["animTiles"])
    plain = Counter(bytes(tiles[i * 28:(i + 1) * 28]) for i in range(4096) if i not in anim and i not in keep).most_common(1)[0][0]
    for i in range(4096):
        if i not in keep:
            tiles[i * 28:(i + 1) * 28] = plain
    level = sorted(hm)[len(hm) // 2]
    models = lvl["models"]
    inst = [r for r in lvl["inst"] if re.match(r"(BSE|base_flag)", models[r[0]] or "", re.I)]
    editor_server.apply_edits(entry, {
        "hm": base64.b64encode(struct.pack("<%dh" % (65 * 65), *([level] * (65 * 65)))).decode(),
        "tiles": base64.b64encode(bytes(tiles)).decode(),
        "pth": base64.b64encode(bytes(128 * 128)).decode(),      # the river's water and mud went with its tiles
        "instFull": inst,
        "s6": {"extra": (lvl["s6"] or {}).get("extra", 0), "records": []},
        "s10": [],
    })
    name = name.strip() or "Empty map"
    author = author.strip() or "unknown"
    out_dir = out_dir or PORT_MAPS or EXPORT
    mod_id = free_id(f"{slug(author)}.{slug(name)}", out_dir)
    json.dump({"id": mod_id, "name": name, "author": author, "version": "1.0.0", "base": EMPTY_BASE,
               "graphics": look or look_of_new()},
              open(os.path.join(dst, "tbmap.json"), "w", encoding="utf-8"), indent=2, ensure_ascii=False)
    r = export(entry, os.path.join(out_dir, mod_id + ".tbmap"), name, author, "1.0.0", mod_id)
    return _made(r, entry, look, empty=True)


def main(argv):
    if len(argv) >= 2 and argv[1] == "--new-empty":
        p = argparse.ArgumentParser(prog="tb_tbmap.py --new-empty")
        p.add_argument("--name", default="")
        p.add_argument("--author", default="")
        p.add_argument("--graphics", choices=GRAPHICS, default="")
        a = p.parse_args(argv[2:])
        r = new_empty(a.name, a.author, look=a.graphics)
        print(r["entry"])
        print("wrote", r["path"], file=sys.stderr)
        return
    if len(argv) >= 3 and argv[1] == "--new":
        p = argparse.ArgumentParser(prog="tb_tbmap.py --new")
        p.add_argument("entry")
        p.add_argument("--name", default="")
        p.add_argument("--author", default="")
        p.add_argument("--graphics", choices=GRAPHICS, default="")
        a = p.parse_args(argv[2:])
        r = new(a.entry, a.name, a.author, look=a.graphics)
        print(r["entry"])
        print("wrote", r["path"], file=sys.stderr)
        return
    if len(argv) == 3 and argv[1] == "--import":
        r = import_(argv[2])
        print(r["entry"])
        if r["kept"]:
            print("note: the earlier edit of this level is kept in", r["kept"], file=sys.stderr)
        return
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("entry")
    p.add_argument("out", nargs="?")
    p.add_argument("--name", default="")
    p.add_argument("--author", default="")
    p.add_argument("--id", default="")
    p.add_argument("--version", default="")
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
