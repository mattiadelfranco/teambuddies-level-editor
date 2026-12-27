"""tb_workshop.py - the Weapon workshop: weapons the player makes from the game's, each kept on its own.

A weapon made here is a .json file of its own in WEAPON_SETS/mine: the game's weapon it started from (`base`), what was
changed of it and of its shot, its looks and its name. The game has no room for a 90th weapon, so to be played one takes
the place of a weapon that crates build (`place`, that one's toy): into() writes it there as a weapon set
(tb_weapons.py, the port's docs/TBWEAPONS_FORMAT.md). The weapon it started from stays the game's.

    {"format": 1, "id": "doom-cannon", "name": "Doom Cannon", "base": 0, "place": 9 or null, "icon": 36 or null,
     "weapon": {field: value}, "shot": {field: value},
     "looks": {folder: {"colors": {"RRGGBB": "RRGGBB"}, "models": {mesh: record}, "from": {mesh: file name}}}}
"""
import base64
import copy
import json
import os
import re
import tempfile

import hd_arm_obj
import tb_weapons

FREE_SHOTS = (35, 44, 45, 71)      # shots no weapon of the game fires
MAX_FILE = 1 << 20
MAX_MODEL = 8 << 20                # an .obj, its .mtl and its picture, each
KEYS = {"format", "id", "name", "base", "place", "icon", "weapon", "shot", "looks"}
ARMS = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "web", "js", "hd_arms.dat")


def places(game):
    """the toys a weapon can take the place of, and those one can start from: {"places": [toy], "bases": [weapon]}"""
    ok = {t: v["weapon"] for t, v in game["toys"].items() if game["weapons"][v["weapon"]]["folder"]}
    plain = [t for t, w in ok.items() if not game["weapons"][w]["own_code"]]
    return {"places": plain, "bases": sorted({ok[t] for t in plain})}


def _name(weapon):
    name = weapon.get("name")
    if not isinstance(name, str) or not re.fullmatch(r"[\x21-\x7e]([\x20-\x7e]{0,26}[\x21-\x7e])?", name):
        raise ValueError("A name is 1 to 28 plain letters, digits or signs (no accents).")
    return name


def check(weapon, game):
    """Raises ValueError for one this version would not write."""
    if not isinstance(weapon, dict) or weapon.get("format") != 1 or set(weapon) - KEYS:
        raise ValueError("not a weapon of the workshop")
    _name(weapon)
    can = places(game)
    if type(weapon.get("base")) is not int or weapon["base"] not in can["bases"]:
        raise ValueError("no such weapon to start from")
    if weapon.get("place") is not None and (type(weapon["place"]) is not int or weapon["place"] not in can["places"]):
        raise ValueError("that toy can't give its place")
    if set(weapon.get("weapon") or {}) & {"shot", "hd_colors", "hd_models"}:
        raise ValueError("not a weapon of the workshop")
    looks = weapon.get("looks") or {}
    if not isinstance(looks, dict) or not all(isinstance(v, dict) and str(k).isdigit() for k, v in looks.items()):
        raise ValueError("not a weapon of the workshop")
    home = game["weapons"][weapon["base"]]["toys"][0]
    into({}, dict(weapon, place=home if weapon.get("place") is None else weapon["place"]), game)


# ---- into a set and out of it ----
def _shots_of(numbers, game):
    """{weapon: the shot it fires} with the set's changes"""
    out = {n: w["shot"] for n, w in enumerate(game["weapons"])}
    out.update({int(n): r["shot"] for n, r in (numbers.get("weapons") or {}).items() if "shot" in r})
    return out


def _children(numbers, game):
    out = {n: s["child_shot"] for n, s in enumerate(game["shots"])}
    out.update({int(n): r["child_shot"] for n, r in (numbers.get("shots") or {}).items() if "child_shot" in r})
    return set(out.values())


def out_of(numbers, toy, game):
    """the set without the weapon that is in a toy's place"""
    numbers, n = copy.deepcopy(numbers), game["toys"][toy]["weapon"]
    shot = _shots_of(numbers, game)[n]
    (numbers.get("weapons") or {}).pop(str(n), None)
    (numbers.get("toys") or {}).pop(str(toy), None)
    if shot in FREE_SHOTS and shot not in _shots_of(numbers, game).values() or shot == game["weapons"][n]["shot"] and game["shots"][shot]["weapons"] == [n]:
        (numbers.get("shots") or {}).pop(str(shot), None)
    return tb_weapons.tidy(numbers, game)


def _own_shot(numbers, n, like, game):
    """a shot only weapon n fires, to change: the one it has, or one nobody has"""
    fires, children = _shots_of(numbers, game), _children(numbers, game)
    alone = lambda s: not any(w != n and k == s for w, k in fires.items()) and s not in children and str(s) not in (numbers.get("shots") or {})
    can = [s for s in (like, game["weapons"][n]["shot"], *FREE_SHOTS) if alone(s)]
    if not can:
        raise ValueError("No room for another weapon with a shot of its own here: put its damage, blast and flight back to the game's, or choose another place.")
    return can[0]      # how it looks as it flies comes with the weapon's model (the P_*.LOD of its folder), not with the shot


def into(numbers, weapon, game):
    """the set with the weapon in its toy's place"""
    toy = weapon.get("place")
    if toy is None:
        raise ValueError("Choose first which weapon of the crates it takes the place of.")
    name, numbers = _name(weapon), out_of(numbers or {}, toy, game)
    base, n = game["weapons"][weapon["base"]], game["toys"][toy]["weapon"]
    record = {f: base[f] for f in tb_weapons.WEAPON_FIELDS if base.get(f) is not None}
    record.update(weapon.get("weapon") or {})
    shot, changes = base["shot"], weapon.get("shot") or {}
    was = game["shots"][shot]
    if any(was.get(f) != v for f, v in changes.items()):
        full = {f: was[f] for f in tb_weapons.SHOT_FIELDS if was.get(f) is not None}
        full.update(changes)
        if was.get("child_shot") is None and "child_shot" not in changes:
            full["child_count"] = 0
        shot = _own_shot(numbers, n, base["shot"], game)
        numbers.setdefault("shots", {})[str(shot)] = full
    record["shot"] = shot
    look = (weapon.get("looks") or {}).get(str(record["model_folder"])) or {}
    colors = {a: b for a, b in (look.get("colors") or {}).items() if a != b}
    if colors:
        record["hd_colors"] = colors
    if look.get("models"):
        record["hd_models"] = dict(look["models"])
    numbers.setdefault("weapons", {})[str(n)] = record
    icon = weapon.get("icon")
    numbers.setdefault("toys", {})[str(toy)] = {**dict.fromkeys(tb_weapons.TOY_NAMES, name),
                                                "icon": game["toys"][base["toys"][0]]["icon"] if icon is None else icon}
    numbers = tb_weapons.tidy(numbers, game)
    tb_weapons.check(numbers)
    return numbers


# ---- the files ----
def _folder(sets):
    return os.path.join(sets, "mine")


def _path(sets, id_):
    if not re.fullmatch(r"[a-z0-9][a-z0-9-]{0,47}", str(id_)):
        raise ValueError("not a weapon's file name")
    return os.path.join(_folder(sets), id_ + ".json")


def all_of(sets, game):
    """the weapons made here, the last saved first; one that can't be read is left out"""
    out, folder = [], _folder(sets)
    for f in os.listdir(folder) if os.path.isdir(folder) else []:
        try:
            path = _path(sets, f[:-5]) if f.endswith(".json") else ""
            if not path or os.path.getsize(path) > MAX_FILE:
                continue
            with open(path, encoding="utf-8") as g:
                weapon = json.load(g)
            check(weapon, game)
        except (OSError, ValueError, KeyError, TypeError, AttributeError):
            continue
        out.append((-os.path.getmtime(path), dict(weapon, id=f[:-5])))
    return [w for _, w in sorted(out, key=lambda x: (x[0], x[1]["id"]))]


def save(sets, weapon, game):
    weapon = dict(weapon)
    try:
        check(weapon, game)
    except (KeyError, TypeError, AttributeError):
        raise ValueError("not a weapon of the workshop")
    os.makedirs(_folder(sets), exist_ok=True)
    if not weapon.get("id"):
        stem = re.sub(r"[^a-z0-9]+", "-", weapon["name"].lower()).strip("-")[:40] or "weapon"
        weapon["id"], n = stem, 2
        while os.path.exists(_path(sets, weapon["id"])):
            weapon["id"], n = f"{stem}-{n}", n + 1
    path = _path(sets, weapon["id"])
    text = json.dumps(weapon, indent=1)
    if len(text) > MAX_FILE:
        raise ValueError("The weapon is larger than 1 MB.")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    return weapon


def delete(sets, id_):
    os.remove(_path(sets, id_))


def set_of(weapons, game):
    """one set with all of these weapons; ValueError when two want one place"""
    numbers, had = {}, {}
    for w in weapons:
        toy = w.get("place")
        if toy in had:
            raise ValueError(f"{had[toy]} and {w['name']} take the same place in the crates: choose another for one of them.")
        numbers = into(numbers, w, game)
        had[toy] = w["name"]
    return numbers


# ---- a 3D model of the player's ----
def _lay(parts, box):
    """how a model lies where the game's drawing does, to begin with: its longest side along that one's longest, never as
    in a mirror. [[axis, 1 or -1] x 3]"""
    pts = [v for _, tris in parts for t in tris for v in t]
    if not pts:
        raise ValueError("The model has no faces.")
    size = [max(p[k] for p in pts) - min(p[k] for p in pts) for k in range(3)]
    axes = [None] * 3
    for a, b in zip(sorted(range(3), key=lambda k: size[k]), sorted(range(3), key=lambda k: box[1][k] - box[0][k])):
        axes[b] = [a, 1]
    if [a for a, _ in axes] not in ([0, 1, 2], [1, 2, 0], [2, 0, 1]):
        axes[max(range(3), key=lambda k: box[1][k] - box[0][k])][1] = -1
    return axes


def model(body):
    """{"model": the drawing's record (base64), "axes", "long": the drawing's longest axis} of an .obj for a mesh of the game's: {"mesh", "obj", "mtl", "png" (base64), "axes": [[axis,
    1 or -1] x 3] or null, "scale", "ink"}, by the game's own tool"""
    mesh = int(str(body.get("mesh", "")), 16)
    files = {}
    for key in ("obj", "mtl", "png"):
        text = str(body.get(key) or "")
        if len(text) > MAX_MODEL * 4 // 3 + 4:
            raise ValueError("A file is larger than 8 MB: a weapon needs a much simpler model.")
        files[key] = base64.b64decode(text, validate=True)
    with open(ARMS, "rb") as f:
        box = hd_arm_obj.boxes(f.read()).get(mesh)
    if not box:
        raise ValueError("The game has no HD drawing of this model, so yours has no place to go. Choose another model first.")
    axes, scale, ink = body.get("axes"), float(body.get("scale") or 1), body.get("ink") is not False
    if axes is not None:
        axes = [[int(a), -1 if s == -1 else 1] for a, s in axes]
        if sorted(a for a, _ in axes) != [0, 1, 2]:
            raise ValueError("each axis once")
    if not 0.2 <= scale <= 3:
        raise ValueError("a size from 0.2 to 3")
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "model.obj")
        text = files["obj"].decode("utf-8", "replace")
        with open(path, "w", encoding="utf-8") as f:      # its colours are in the .mtl that came with it, whatever its name
            f.write(re.sub(r"(?m)^[ \t]*mtllib[^\n]*", "", text) if not files["mtl"] else "mtllib model.mtl\n" + re.sub(r"(?m)^[ \t]*mtllib[^\n]*", "", text))
        with open(os.path.join(tmp, "model.mtl"), "wb") as f:
            f.write(files["mtl"])
        try:
            parts = hd_arm_obj.read_obj(path)
            axes = axes or _lay(parts, box)
            made = lambda parts: {"model": base64.b64encode(hd_arm_obj.drawing(parts, mesh, box, axes, scale, ink)).decode(),
                                  "axes": axes, "long": max(range(3), key=lambda k: box[1][k] - box[0][k])}
            if not files["png"]:
                return made(parts)
            with open(os.path.join(tmp, "model.png"), "wb") as f:
                f.write(files["png"])
            picture, tris = hd_arm_obj.read_png(os.path.join(tmp, "model.png")), []
            hd_arm_obj.read_obj(path, tris)
            side = max(picture[:2])
            step = side / 16.0
            while True:      # as the tool does: coarser until it fits
                try:
                    return made(hd_arm_obj.painted(tris, picture, step, 32))
                except ValueError as e:
                    if ("bytes" not in str(e) and "pieces" not in str(e)) or step > 4 * side:
                        raise
                step *= 1.4
        except (IndexError, AssertionError, OverflowError, RecursionError):
            raise ValueError("This model could not be read: an .obj with at most a few thousand faces works best.")
