"""tb_weapons.py - weapon sets: the numbers of the game's weapons and of the shots they fire, changed by name.

A set is what the PC port reads (its docs/TBWEAPONS_FORMAT.md): {"weapons": {number: {field: value}}, "shots": {...},
"toys": {...}}, with only what differs from the game. It travels on its own as a .tbweapons file (a zip with
manifest.json and weapons.json) or inside a map's .tbmap as weapons.json. Nothing of the disc is in one.

The game's own values are read from the player's disc while the editor runs (WEAPONS.BIN, PROJECTILES.BIN, TOYS.BIN
and VEHICLES.BIN of DAT entry 953; the toys' names of entries 15 to 17), so the page can show what a field is before
it is changed. The checks are the port's (runtime/weapon_set.cpp): the same names and ranges.
"""
import base64
import io
import json
import os
import re
import struct
import zipfile

from tb_statics import VEHICLE_CLASS, parse_toys

WEAPONS, SHOTS, TOYS = 89, 82, 180
FREE = {"weapons": (29, 34, 35, 47), "shots": (35, 44, 45, 71), "toys": (36, 45, 49, 55)}      # where the game keeps the new ones: no set names them
NEW = 4                      # weapons a set can add to a battle, each with its shot and its toy: numbered on from the game's
WEAPON_CLASS = 2
# field: (the word of its record, lowest, highest); word None: not a number of the record (see _weapon and _shot)
WEAPON_FIELDS = {
    "start_ammo": (1, 0, 9999), "ammo_per_shot": (2, 0, 9999), "ticks_between_shots": (3, 0, 2000),
    "pause_after_burst": (4, 0, 2000), "spread": (5, 0, 4096), "shots_per_burst": (7, 0, 1000),
    "ai_range": (8, 0, 32767), "launch_speed": (9, 0, 32767), "launch_elevation": (10, -4096, 4096),
    "shot": (11, 0, SHOTS + NEW - 1), "lock_min_distance": (14, 0, 32767), "lock_max_distance": (15, 0, 32767),
    "shots_per_trigger": (20, 1, 16), "fire_on_release": (21, 0, 1), "recoil": (22, 0, 511),
    "ai_value": (23, 0, 32767), "ai_distance": (24, 0, 32767),
    "sounds_like": (None, 0, WEAPONS - 1), "lasting_sound": (None, 0, 1), "upgraded": (None, 0, 1),
    "thrown": (None, 0, 1), "model_folder": (0, 0, 61),
}
SHOT_FIELDS = {
    "class": (None, 1, 7), "acceleration": (1, -32768, 32767), "gravity": (3, -32768, 32767),
    # these two are named the wrong way round: the first is the speed a shot loses in a step as it follows, the second the
    # angle it can turn by. The game calls them seek_slowdown and seek_turn now, and still reads these, as older ones do
    "homing_turn": (4, 0, 32767), "homing_speed": (5, 0, 32767), "bounce": (7, 0, 32767), "damage": (8, 0, 255),
    "fuse_ticks": (9, -30, 32767), "blast_radius": (10, 0, 32767), "range": (11, 0, 32767),
    "seek_distance": (12, 0, 32767), "seek_cone": (13, 0, 4096), "retarget_ticks": (14, 0, 32767),
    "max_speed": (17, 0, 32767), "temperature": (22, -32768, 32767), "knockback": (24, 0, 511),
    "child_shot": (None, 0, SHOTS + NEW - 1), "child_count": (None, 0, 8),
    "trail_like": (None, 0, SHOTS - 1), "launch_effect_like": (None, 0, SHOTS - 1),
    "end_effect_like": (None, 0, SHOTS - 1), "model_like": (None, 0, SHOTS - 1),
}
TOY_NUMBERS = {"weapon": (0, WEAPONS + NEW - 1), "icon": (36, 62)}
TOY_NAMES = ("name_en", "name_it", "name_es")
MAX_COLORS, MAX_MODELS, MAX_MODEL = 32, 8, 192 << 10     # of a weapon's own HD look: "hd_colors", "hd_models" and "hd_textured" (a drawing's bytes)
ICON_SIDE, MAX_ICON = 64, 16 << 10      # a toy's own picture, "icon_png": PNG, 64 x 64, RGBA of 8 bits; its bytes
MAX_BYTES = 1 << 20          # a .tbweapons file
MAX_JSON = 1 << 20             # its weapons.json: what the port sends to the players of an online battle
# what the game decides by the weapon's number, in its code: the sound that lasts while it fires, the mark of an
# upgraded weapon, shots thrown like grenades
LASTING_SOUND = {8, 9, 10, 14, 19, 37, 42, 45, 46, 60, 66, 69, 77, 82, 87}
UPGRADED = {38, 50, 51, 52, 53, 54, 55, 57, 59, 60, 61, 63, 65, 66, 68, 69, 70, 72, 73, 74, 76, 77, 78, 79, 80}
THROWN = {2, 5, 51, 54, 58, 59, 62, 63, 67, 68, 71, 72, 75, 76}
# weapons with code of their own in the game: a set changes their numbers, not what they do
OWN_CODE = {11, 37, 40, 81, 82, 85, 86, 87}
# folders of weapon files on the disc that no weapon of the game uses
SPARE_FOLDERS = {1: "Animal gun", 5: "Bow", 8: "Double barrel", 22: "Single barrel", 26: "Snowball glove",
                 57: "Super shotgun (a copy)", 61: "Upgraded laser"}
FIRST_FOLDER = 1058          # weapon folder n: DAT entry 1058 + n


def _records(d, size, count=None):
    n = struct.unpack_from("<I", d, 0)[0]
    if count is not None and n != count:
        raise ValueError(f"{count} records expected, {n} found")
    if len(d) < 4 + n * size:
        raise ValueError("a table cut short")
    return [struct.unpack_from(f"<{size // 4}i", d, 4 + i * size) for i in range(n)]


def _weapon(n, w):
    out = {f: w[word] for f, (word, _, _) in WEAPON_FIELDS.items() if word is not None}
    out.update(sounds_like=n, lasting_sound=int(n in LASTING_SOUND), upgraded=int(n in UPGRADED),
               thrown=int(n in THROWN))
    return out


def _shot(n, s, cls):
    out = {f: s[word] for f, (word, _, _) in SHOT_FIELDS.items() if word is not None}
    child = s[25] & 0xFFFF
    out.update({"class": cls, "child_shot": child if child < SHOTS else None, "child_count": s[25] >> 16 & 0xFFFF,
                "trail_like": n, "launch_effect_like": n, "end_effect_like": n, "model_like": n})
    return out


def _names(raw, lang):
    """the toys' names in one language (DAT entry 15 + lang: line i + 1 is toy i)"""
    path = os.path.join(raw, f"{15 + lang:04d}.bin")
    if not os.path.exists(path):
        return {}
    with open(path, "rb") as f:
        lines = [x for x in f.read().decode("latin-1").splitlines() if x.strip()]
    return {i: re.sub(r"^_C", "", x).strip() for i, x in enumerate(lines[1:1 + TOYS])}


def _flies(folder):
    """the model of what a weapon fires, among its files (P_*.LOD), or None: the shot is only its trail and its light"""
    return min((n for n in os.listdir(folder) if n.startswith("P_") and n.endswith(".LOD")), default=None) if os.path.isdir(folder) else None


def game(bind, raw=None):
    """The game's own weapons, as the page shows them:
    {"weapons": [{field: value, "folder": has files, "toys": [toy], "vehicles": [vehicle], "own_code"}],
     "shots": [{field: value, "weapons": [weapon], "flies": the folder whose files have the model it flies with, or None, "flier": that file}], "toys": {toy: {"weapon", "icon", "name_en", ...}},
     "fields": {"weapons": {field: [lowest, highest]}, "shots": {...}}, "folders": {folder: name of a spare one}}"""
    def read(name):
        with open(os.path.join(bind, "0953", name), "rb") as f:
            return f.read()
    wrec = _records(read("WEAPONS.BIN"), 100, WEAPONS)
    pdata = read("PROJECTILES.BIN")
    srec = _records(pdata, 108, SHOTS)
    classes = struct.unpack_from(f"<{SHOTS}I", pdata, 4 + SHOTS * 108)
    tdata = read("TOYS.BIN")
    toys = parse_toys(tdata)
    try:
        vehicles = _records(read("VEHICLES.BIN"), 176)
    except (OSError, ValueError, struct.error):
        vehicles = []
    names = [_names(raw, lang) for lang in range(3)] if raw else [{}, {}, {}]
    weapons = [dict(_weapon(n, w), toys=[], vehicles=[], own_code=n in OWN_CODE,
                    folder=os.path.isdir(os.path.join(bind, f"{FIRST_FOLDER + w[0]:04d}")) if w[0] >= 0 else False)
               for n, w in enumerate(wrec)]
    shots = [dict(_shot(n, s, classes[n]), weapons=[]) for n, s in enumerate(srec)]
    out_toys = {}
    for t, (cls, index) in enumerate(toys):
        if cls == WEAPON_CLASS and 0 <= index < WEAPONS:
            weapons[index]["toys"].append(t)
            toy = {"weapon": index, "icon": struct.unpack_from("<i", tdata, 4 + t * 12 + 8)[0]}
            for key, of in zip(TOY_NAMES, names):
                toy[key] = of.get(t, "")
            out_toys[t] = toy
    vehicle_toy = {}
    for t, (cls, index) in enumerate(toys):
        if cls == VEHICLE_CLASS:
            vehicle_toy.setdefault(index, t)
    for v, rec in enumerate(vehicles):
        for n in set(rec[1:4]):
            if 0 <= n < WEAPONS and (n or rec[1] == 0) and v in vehicle_toy:
                weapons[n]["vehicles"].append(vehicle_toy[v])
    for n, w in enumerate(weapons):
        if 0 <= w["shot"] < SHOTS:
            shots[w["shot"]]["weapons"].append(n)
    flying = {f: _flies(os.path.join(bind, f"{FIRST_FOLDER + f:04d}")) for f in range(62)}
    for s in shots:
        s["flies"] = next((weapons[n]["model_folder"] for n in s["weapons"] if flying.get(weapons[n]["model_folder"])), None)
        s["flier"] = flying.get(s["flies"])
    return {"weapons": weapons, "shots": shots, "toys": out_toys,
            "fields": {"weapons": {f: [lo, hi] for f, (_, lo, hi) in WEAPON_FIELDS.items()},
                       "shots": {f: [lo, hi] for f, (_, lo, hi) in SHOT_FIELDS.items()}},
            "folders": SPARE_FOLDERS}


def _whole(value, low, high):
    return type(value) is int and low <= value <= high


def _check_look(name, value, what):
    """a weapon's own HD look: colours of its drawing and what they become, drawings by the hash of the mesh they stand for"""
    size, most = (6, MAX_COLORS) if name == "hd_colors" else (8, MAX_MODELS)
    if not isinstance(value, dict) or len(value) > most:
        raise ValueError(f'{what}: "{name}" is at most {most} of them, by name')
    for key, to in value.items():
        if not re.fullmatch(f"[0-9A-Fa-f]{{{size}}}", str(key)) or not isinstance(to, str):
            raise ValueError(f'{what}: "{name}" has no {str(key)[:16]}')
        if name == "hd_colors":
            if not re.fullmatch("[0-9A-Fa-f]{6}", to):
                raise ValueError(f'{what}: "{str(to)[:16]}" is not a colour')
            continue
        try:
            record = base64.b64decode(to, validate=True)
        except ValueError:
            record = b""
        if name == "hd_textured":
            if not _textured_ok(record):
                raise ValueError(f"{what}: the model with a picture {key} can't be read, or is larger than {MAX_MODEL >> 10} KB")
            continue
        if not 18 <= len(record) <= MAX_MODEL or struct.unpack_from("<I", record)[0] != int(key, 16):
            raise ValueError(f"{what}: the drawing {key} can't be read, or is larger than {MAX_MODEL >> 10} KB")


def _textured_ok(d):
    """hd_textured.cpp's record: its parts are as long as it says, and its picture is one the game reads"""
    if not 48 <= len(d) <= MAX_MODEL or d[:6] != b"TBHT\1\0":
        return False
    points, corners, png = struct.unpack_from("<III", d, 12)
    at = 48 + points * 14 + corners * (2 if points <= 65536 else 4)
    return points > 0 and corners > 0 and corners % 3 == 0 and at + png == len(d) and png > 33 and d[at:at + 8] == b"\x89PNG\r\n\x1a\n" and \
        max(struct.unpack_from(">II", d, at + 16)) <= 2048


def icon_ok(text):
    try:
        d = base64.b64decode(text, validate=True)
        return len(d) <= MAX_ICON and d[:8] == b"\x89PNG\r\n\x1a\n" and struct.unpack_from(">IIBBBBB", d, 16) == (ICON_SIDE, ICON_SIDE, 8, 6, 0, 0, 0)
    except (TypeError, ValueError, struct.error):
        return False


def _check_records(records, fields, count, what):
    if not isinstance(records, dict):
        raise ValueError(f'"{what}" is not an object')
    for key, record in records.items():
        if not (isinstance(key, str) and key.isascii() and key.isdigit() and int(key) < count):
            raise ValueError(f"{what}: no number {str(key)[:16]}")
        if not isinstance(record, dict):
            raise ValueError(f"{what} {key} is not an object")
        for name, value in record.items():
            if what == "weapons" and name in ("hd_colors", "hd_models", "hd_textured"):
                _check_look(name, value, f"{what} {key}")
                continue
            if name not in fields:
                raise ValueError(f'{what} {key}: no field "{str(name)[:32]}"')
            _, low, high = fields[name]
            if not _whole(value, low, high):
                raise ValueError(f'{what} {key}: "{name}" must be a whole number from {low} to {high}')


def check(numbers):
    """Raises ValueError for a set the game would refuse."""
    if not isinstance(numbers, dict):
        raise ValueError("the set is not an object")
    for key in numbers:
        if key not in ("weapons", "shots", "toys"):
            raise ValueError(f'no part "{str(key)[:32]}" in a set')
    shots = numbers.get("shots", {})
    for part, records, fields, count in (("weapons", numbers.get("weapons", {}), WEAPON_FIELDS, WEAPONS), ("shots", shots, SHOT_FIELDS, SHOTS)):
        _check_records(records, {**fields, "like": (None, 0, count - 1)}, count + NEW, part)
        for key, r in records.items():
            if ("like" in r) != (int(key) >= count):
                raise ValueError(f'{part} {key}: "like", the one of the game it starts as, is for a new one, and a new one needs it')
    for part, places in FREE.items():
        taken = [k for k in (numbers.get(part) or {}) if str(k).isdigit() and int(k) in places]
        if taken:
            raise ValueError(f"{part} {taken[0]}: the game keeps a new one there")
    child = {int(k): v["child_shot"] for k, v in shots.items() if "child_shot" in v}
    for first in child:
        at, steps = child[first], 0
        while at in child:
            if at == first or steps > SHOTS + NEW:
                raise ValueError(f"shots {first}: its children come back to it")
            at, steps = child[at], steps + 1
    toys = numbers.get("toys", {})
    if not isinstance(toys, dict):
        raise ValueError('"toys" is not an object')
    for key, toy in toys.items():
        if not (isinstance(key, str) and key.isascii() and key.isdigit() and int(key) < TOYS + NEW):
            raise ValueError(f"toys: no number {str(key)[:16]}")
        if not isinstance(toy, dict):
            raise ValueError(f"toys {key} is not an object")
        for name, value in toy.items():
            if name in TOY_NUMBERS:
                low, high = TOY_NUMBERS[name]
                if not _whole(value, low, high):
                    raise ValueError(f'toys {key}: "{name}" must be a whole number from {low} to {high}')
            elif name in TOY_NAMES:
                if not isinstance(value, str) or not 1 <= len(value) <= 28 or any(not 32 <= ord(c) <= 126 for c in value):
                    raise ValueError(f'toys {key}: "{name}" must be 1 to 28 plain letters, digits or signs')
            elif name == "icon_png":
                if not icon_ok(value):
                    raise ValueError(f'toys {key}: "icon_png" must be a PNG of {ICON_SIDE} x {ICON_SIDE}, RGBA, of at most {MAX_ICON >> 10} KB')
            else:
                raise ValueError(f'toys {key}: no field "{str(name)[:32]}"')
        if int(key) >= TOYS and (str(toy.get("weapon")) not in (numbers.get("weapons") or {}) or "name_en" not in toy):
            raise ValueError(f"toys {key}: a new one needs its weapon and its name")
    if len(json.dumps(numbers)) > MAX_JSON:
        raise ValueError(f"the set is larger than {MAX_JSON >> 10} KB")


def tidy(numbers, of_game=None):
    """The set without its empty parts and, knowing the game's values (game()), without what is the game's anyway.
    Records in the order of their numbers, so the same set is the same file."""
    out = {}
    for part in ("weapons", "shots", "toys"):
        kept = {}
        for key in sorted(numbers.get(part) or {}, key=int):
            record = dict(numbers[part][key])
            if of_game:
                own = of_game[part].get(int(key), {}) if part == "toys" else dict(enumerate(of_game[part])).get(int(key), {})      # a new one: all of it is its own
                record = {f: v for f, v in record.items() if own.get(f) != v}
            if record:
                kept[str(int(key))] = record
        if kept:
            out[part] = kept
    return out


def is_empty(numbers):
    return not tidy(numbers or {})


# ---- a level's own set: mods/<entry>/weapons.json, the file its .tbmap carries ----
def level_set(folder):
    """the set saved with a level's edit, {} without (or with one this version would refuse)"""
    try:
        with open(os.path.join(folder, "weapons.json"), encoding="utf-8") as f:
            numbers = json.load(f)
        check(numbers)
        return numbers
    except (OSError, ValueError):
        return {}


def save_level_set(folder, numbers, of_game=None):
    numbers = tidy(numbers or {}, of_game)
    check(numbers)
    path = os.path.join(folder, "weapons.json")
    if numbers:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(numbers, f, indent=1)
    elif os.path.exists(path):
        os.remove(path)
    return numbers


# ---- sets on their own: .tbweapons files in one folder ----
def file_name(name):
    """a set's file from its name: letters, digits and dashes"""
    return (re.sub(r"[^a-z0-9]+", "-", str(name).lower()).strip("-")[:48] or "weapons") + ".tbweapons"


def _path(folder, file):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,47}\.tbweapons", str(file)):
        raise ValueError("not a set's file name")
    return os.path.join(folder, file)


def pack(name, author, numbers):
    """the bytes of a .tbweapons file"""
    numbers = tidy(numbers)
    check(numbers)
    name = str(name).strip()
    if not name or len(name.encode("utf-8")) > 64:
        raise ValueError("a set needs a name, of 64 bytes at most")
    manifest = {"format": 1, "name": name}
    if str(author or "").strip():
        manifest["author"] = str(author).strip()[:64]
    out = io.BytesIO()
    with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(manifest, ensure_ascii=False, indent=1))
        z.writestr("weapons.json", json.dumps(numbers, indent=1))
    return out.getvalue()


def unpack(data):
    """(manifest, numbers) of a .tbweapons file's bytes; ValueError for one the game would refuse"""
    if len(data) > MAX_BYTES:
        raise ValueError("larger than 1 MB")
    try:
        with zipfile.ZipFile(io.BytesIO(data)) as z:
            sizes = {i.filename: i.file_size for i in z.infolist()}
            if "manifest.json" not in sizes or "weapons.json" not in sizes:
                raise ValueError("no manifest.json or no weapons.json")
            if sizes["manifest.json"] > MAX_JSON or sizes["weapons.json"] > MAX_JSON:
                raise ValueError(f"a file inside is larger than {MAX_JSON >> 10} KB")
            manifest = json.loads(z.read("manifest.json").decode("utf-8"))
            numbers = json.loads(z.read("weapons.json").decode("utf-8"))
    except (zipfile.BadZipFile, UnicodeDecodeError, json.JSONDecodeError) as e:
        raise ValueError(f"not a weapon set: {e}")
    if not isinstance(manifest, dict) or manifest.get("format") != 1:
        raise ValueError("a format this version does not read")
    check(numbers)
    return manifest, numbers


def list_sets(folder):
    """[{file, name, author, weapons, shots, toys}] of the folder's sets, by name; one that can't be read is left out"""
    out = []
    for f in sorted(os.listdir(folder)) if os.path.isdir(folder) else []:
        try:
            with open(_path(folder, f), "rb") as g:
                manifest, numbers = unpack(g.read(MAX_BYTES + 1))
        except (OSError, ValueError):
            continue
        out.append({"file": f, "name": str(manifest.get("name", ""))[:64] or f, "author": str(manifest.get("author", ""))[:64],
                    **{part: len(numbers.get(part, {})) for part in ("weapons", "shots", "toys")}})
    return sorted(out, key=lambda s: s["name"].lower())


def read_set(folder, file):
    with open(_path(folder, file), "rb") as f:
        manifest, numbers = unpack(f.read(MAX_BYTES + 1))
    return {"file": file, "name": str(manifest.get("name", ""))[:64], "author": str(manifest.get("author", ""))[:64],
            "numbers": numbers}


def write_set(folder, name, author, numbers, file=""):
    """Saves a set as its .tbweapons file: over `file` when it is given (the set that was opened), else under a new
    name made from the set's. Returns the file's name."""
    data = pack(name, author, numbers)
    os.makedirs(folder, exist_ok=True)
    if not file:
        file, n = file_name(name), 2
        while os.path.exists(os.path.join(folder, file)):
            file, n = file_name(name)[:-len(".tbweapons")][:44] + f"-{n}.tbweapons", n + 1
    path = _path(folder, file)
    with open(path + ".tmp", "wb") as f:
        f.write(data)
    os.replace(path + ".tmp", path)
    return file


def delete_set(folder, file):
    os.remove(_path(folder, file))
