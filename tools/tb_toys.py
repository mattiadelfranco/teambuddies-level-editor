"""tb_toys.py - TOYS.BIN: the 180 things a pile of crates can turn into, and their pictures.

The pictures are read from the player's own disc while the editor runs (docs/FORMATS.md, "Crate recipes"): weapons and
power-ups have an icon, buddies and vehicles are shown with their 3D model (their icons look all the same).
"""
import base64
import os
import re
import struct
import zlib

from tb_statics import VEHICLE_CLASS, VEHICLE_ENTRY, parse_toys

POWERUP_CLASS, WEAPON_CLASS, BUDDY_CLASS = 0, 2, 3
WEAPON_ENTRY = 1058          # a weapon's files: DAT entry 1058 + the first number of its WEAPONS.BIN record
WEAPON_RECORD = 100
BUDDY_ENTRY = 1004           # a buddy's: 1004 + its index
SUPER_BUDDIES = {36: 0, 37: 33, 38: 31, 39: 5, 40: 4, 41: 3, 42: 1, 43: 2}   # the super ones wear the plain one's model
TURRETS = range(1150, 1166)
BOSS_VEHICLE = 1200          # a mission's own boss
# the power-ups' icons: files of DAT entry 0, in the order of TOYS.BIN's icon number
FIRST_ICON = 62
ICONS = ("AMMO_CA", "BASE_REP", "BUL_ROUN", "JET_PACK", "POWER_UP", "PUMP_UP", "RANDOM", "R_BOOTS", "SHIELD", "BUL_SPIK",
         "TELEPORT", "VISION", "WEAP_UP", "PU_AMMO", "PU_HEART", "RUBBISH")
SUPER_VISION = 75            # its record names another icon, but its own binoculars are on the disc


def _folder(bind, entry):
    p = os.path.join(bind, f"{entry:04d}")
    return p if os.path.isdir(p) else None


def _model_entry(cls, index, weapons):
    """the DAT entry with the toy's files, None without"""
    if cls == VEHICLE_CLASS:
        return VEHICLE_ENTRY + index
    if cls == BUDDY_CLASS:
        index = SUPER_BUDDIES.get(index, index)
        return BUDDY_ENTRY + index if index < 36 else None
    if cls == WEAPON_CLASS and 4 + WEAPON_RECORD * index + 4 <= len(weapons):
        return WEAPON_ENTRY + struct.unpack_from("<I", weapons, 4 + WEAPON_RECORD * index)[0]
    return None


def _group(cls, entry):
    """the list the editor shows it in, "" for what the game never finished (no files) or keeps for a mission"""
    if cls == POWERUP_CLASS:
        return "powerup"
    if entry is None or entry == BOSS_VEHICLE:
        return ""
    if cls == WEAPON_CLASS:
        return "weapon"
    if cls == BUDDY_CLASS:
        return "buddy"
    return "turret" if entry in TURRETS else "vehicle"


def catalog(bind):
    """[{group, model (DAT entry, or None), vehicle, super}], by toy id"""
    with open(os.path.join(bind, "0953/TOYS.BIN"), "rb") as f:
        toys = parse_toys(f.read())
    with open(os.path.join(bind, "0953/WEAPONS.BIN"), "rb") as f:
        weapons = f.read()
    out = []
    for cls, index in toys:
        entry = _model_entry(cls, index, weapons)
        if entry is not None and not _folder(bind, entry):
            entry = None
        out.append({"group": _group(cls, entry), "model": entry if cls in (VEHICLE_CLASS, BUDDY_CLASS) else None,
                    "vehicle": cls == VEHICLE_CLASS, "super": cls == BUDDY_CLASS and index in SUPER_BUDDIES})
    return out


def battle_sets(bind):
    """what BATTLE SELECT's TOYS row offers: [{name, pairs}], in its order"""
    folder, out = os.path.join(bind, "0953"), []
    for f in os.listdir(folder):
        m = re.fullmatch(r"(\d+)_BT_(.+)\.BIN", f)
        if m:
            with open(os.path.join(folder, f), "rb") as g:
                v = struct.unpack_from("<12H", g.read(), 4)
            out.append((int(m.group(1)), {"name": m.group(2).replace("_", " "),
                                          "pairs": [list(v[i:i + 2]) for i in range(0, 12, 2)]}))
    return [s for _, s in sorted(out, key=lambda s: s[0])]


PILES = {2: 6, 3: 12}         # the piles a pad knows, by how many crates wide it is (docs/FORMATS.md, "Crate recipes")


def bigger_piles(sets, catalog):
    """Recipes to start from for the 6 piles only pads of 3 x 3 crates have (in the port's order: 3 in a row, one and
    two high, 3 x 2, 3 x 3), and one without a vehicle in case the last has no room: per set of BATTLE SELECT, from the
    game's other sets, their largest piles' toys first and nothing the set itself has."""
    out = []
    rows = [p for i in (5, 4, 3, 2, 1, 0) for s in sets for p in [s["pairs"][i]]]
    for s in sets:
        used, more = {t for p in s["pairs"] for t in p}, []
        for kind in ("weapon", "buddy", "weapon", "buddy", "buddy", "vehicle", "buddy"):
            def fits(p, kind=kind):
                return all(catalog[t]["group"] == kind for t in p)
            pair = (next((p for p in rows if fits(p) and p[0] != p[1] and not used & set(p)), None)
                    or next((p for p in rows if fits(p) and not used & set(p)), None)
                    or next((p for p in rows if fits(p)), s["pairs"][5]))
            used |= set(pair)
            more.append(list(pair))
        out.append(more)
    return out


def valid_pairs(pairs, size=2):
    """a map's own recipes: a pair [normal, mega] of toy ids for each pile of its pads"""
    return (isinstance(pairs, list) and len(pairs) == PILES[size]
            and all(isinstance(p, list) and len(p) == 2
                    and all(type(t) is int and 0 <= t < 184 for t in p) for p in pairs))      # from 180: the map's own weapons (tb_weapons.NEW)


def tim_png(d):
    """a 4 or 8 bit TIM with its colours, as a PNG (its first colour row; colour 0 is see-through)"""
    magic, kind = struct.unpack_from("<2I", d, 0)
    if magic != 0x10 or kind not in (8, 9):
        raise ValueError("not a TIM with 16 or 256 colours")
    size, _, _, cw, _ = struct.unpack_from("<I4H", d, 8)
    colours = [bytes(((v & 31) * 255 // 31, (v >> 5 & 31) * 255 // 31, (v >> 10 & 31) * 255 // 31, 255 if v else 0))
               for v in struct.unpack_from(f"<{cw}H", d, 20)]
    _, _, _, w, h = struct.unpack_from("<I4H", d, 8 + size)
    at, row = 20 + size, w * 2
    if len(d) < at + row * h:
        raise ValueError("a TIM cut short")
    lines = []
    for y in range(h):
        px = d[at + y * row:at + (y + 1) * row]
        if kind == 8:
            px = [n for b in px for n in (b & 15, b >> 4)]
        lines.append(b"\0" + b"".join(colours[p] for p in px))

    def chunk(name, data):
        return struct.pack(">I", len(data)) + name + data + struct.pack(">I", zlib.crc32(name + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", row * (2 if kind == 8 else 1), h, 8, 6, 0, 0, 0))
            + chunk(b"IDAT", zlib.compress(b"".join(lines))) + chunk(b"IEND", b""))


def as_address(png):
    return "data:image/png;base64," + base64.b64encode(png).decode()


def icons(bind, drawn=None):
    """{toy id: its icon as a data: address}; a toy without one is left out. drawn: the folder of the game's own drawings of them
    (toy_<id>.png), where the disc's are not there"""
    if drawn:
        out = {}
        for name in os.listdir(drawn) if os.path.isdir(drawn) else []:
            m = re.fullmatch(r"toy_(\d+)\.png", name)
            if m:
                with open(os.path.join(drawn, name), "rb") as f:
                    out[int(m.group(1))] = as_address(f.read())
        return out
    with open(os.path.join(bind, "0953/TOYS.BIN"), "rb") as f:
        table = f.read()
    with open(os.path.join(bind, "0953/WEAPONS.BIN"), "rb") as f:
        weapons = f.read()
    out = {}
    for toy, (cls, index) in enumerate(parse_toys(table)):
        path = None
        if cls == POWERUP_CLASS:
            n = struct.unpack_from("<i", table, 4 + toy * 12 + 8)[0] - FIRST_ICON
            if toy == SUPER_VISION:
                n = ICONS.index("VISION")
            if 0 <= n < len(ICONS):
                path = os.path.join(bind, "0000", ICONS[n] + ".TIM")
        else:
            entry = _model_entry(cls, index, weapons)
            folder = _folder(bind, entry) if entry is not None else None
            names = sorted(f for f in os.listdir(folder) if f.endswith(".ICO")) if folder else []
            path = os.path.join(folder, names[0]) if names else None
        if path and os.path.exists(path):
            with open(path, "rb") as f:
                d = f.read()
            try:
                out[toy] = as_address(tim_png(d))
            except (ValueError, IndexError, struct.error):
                continue   # shown by its name alone
    return out
