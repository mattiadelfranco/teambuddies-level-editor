"""tb_workshop.py - the Weapon workshop: weapons the player makes from the game's, each kept on its own.

A weapon made here is a .json file of its own in WEAPON_SETS/mine: the game's weapon it started from (`base`), what was
changed of it and of its shot, its looks and its name. into() writes it into a weapon set (tb_weapons.py, the port's
docs/TBWEAPONS_FORMAT.md): a new weapon, with its shot and its toy, on from the game's numbers (at most tb_weapons.NEW in
a battle), or, only when the player wants so, in the place of one that crates build (`place`, that one's toy).

    {"format": 1, "id": "doom-cannon", "name": "Doom Cannon", "base": 0, "place": null or 9, "icon": 36 or null (none chosen),
     "icon_png": its own picture (base64), "icon_made": true when the page made that from the model and not the player, "fires": the game's shot it fires, when not the base's,
     "weapon": {field: value}, "shot": {field: value},
     "looks": {folder, or "s" and the folder of what it fires: {"colors": {"RRGGBB": "RRGGBB"}, "models": {mesh: record},
               "pieces", "pics", "data": what the models were built from (web/js/builder.js)}}}
"""
import base64
import copy
import json
import os
import re
import struct
import subprocess
import tempfile
import zlib

import hd_arm_obj
import hd_model_files
import hd_textured_obj
import tb_weapons

MAX_FILE = 4 << 20
MAX_MODEL = 8 << 20                # an .obj, its .mtl and its picture, each
KEYS = {"format", "id", "name", "base", "place", "icon", "icon_png", "icon_made", "fires", "weapon", "shot", "looks"}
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
    if set(weapon.get("weapon") or {}) & {"shot", "hd_colors", "hd_models", "hd_textured"}:
        raise ValueError("not a weapon of the workshop")
    looks = weapon.get("looks") or {}
    if not isinstance(looks, dict) or not all(isinstance(v, dict) and re.fullmatch("s?[0-9]{1,2}", str(k)) for k, v in looks.items()):
        raise ValueError("not a weapon of the workshop")
    if "fires" in weapon and weapon["fires"] not in {game["weapons"][n]["shot"] for n in can["bases"]}:
        raise ValueError("no such shot")
    if weapon.get("icon_png") is not None:
        icon(weapon["icon_png"])
    into({}, weapon, game)


def icon(text):
    """a picture of the player's as the set takes one: a PNG in RGBA, whatever the browser wrote"""
    if tb_weapons.icon_ok(text):
        return text
    with tempfile.TemporaryDirectory() as tmp:
        path = os.path.join(tmp, "icon.png")
        with open(path, "wb") as f:
            f.write(base64.b64decode(str(text), validate=True)[:1 << 20])
        w, h, rows = hd_arm_obj.read_png(path)
    if (w, h) != (tb_weapons.ICON_SIDE,) * 2:
        raise ValueError("The picture must be 64 x 64.")
    raw = b"".join(b"\0" + b"".join(bytes((*p, 255)) for p in row) for row in rows)
    part = lambda kind, d: struct.pack(">I", len(d)) + kind + d + struct.pack(">I", zlib.crc32(kind + d))
    out = base64.b64encode(b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + part(b"IDAT", zlib.compress(raw, 9)) + part(b"IEND", b"")).decode()
    if not tb_weapons.icon_ok(out):
        raise ValueError("The picture has too many colours. Use a simpler one.")
    return out


# ---- into a set and out of it ----
def _shots_of(numbers, game):
    """{weapon: the shot it fires} with the set's changes"""
    out = {n: w["shot"] for n, w in enumerate(game["weapons"])}
    out.update({int(n): r["shot"] for n, r in (numbers.get("weapons") or {}).items() if "shot" in r})
    return out


def out_of(numbers, toy, game):
    """the set without the weapon that is in a toy's place"""
    numbers = copy.deepcopy(numbers)
    if toy >= tb_weapons.TOYS:
        n = ((numbers.get("toys") or {}).pop(str(toy), None) or {}).get("weapon")
        shot = ((numbers.get("weapons") or {}).pop(str(n), None) or {}).get("shot", 0)
        if shot >= tb_weapons.SHOTS:
            (numbers.get("shots") or {}).pop(str(shot), None)
        return tb_weapons.tidy(numbers, game)
    n = game["toys"][toy]["weapon"]
    shot = _shots_of(numbers, game)[n]
    (numbers.get("weapons") or {}).pop(str(n), None)
    (numbers.get("toys") or {}).pop(str(toy), None)
    if shot >= tb_weapons.SHOTS or shot == game["weapons"][n]["shot"] and game["shots"][shot]["weapons"] == [n]:
        (numbers.get("shots") or {}).pop(str(shot), None)
    return tb_weapons.tidy(numbers, game)


def _own_shot(numbers):
    """a new shot's number, for a weapon whose shot is not the game's as it is"""
    free = [n for n in range(tb_weapons.SHOTS, tb_weapons.SHOTS + tb_weapons.NEW) if str(n) not in (numbers.get("shots") or {})]
    if not free:
        raise ValueError(f"No room for another weapon with a shot of its own here: a battle has {tb_weapons.NEW}. Take one out first, or put this one's shot back to the game's.")
    return free[0]


def new_of(numbers, name=None):
    """the toys of the weapons a set adds to the game's, those of that name"""
    return sorted(int(t) for t, r in (numbers.get("toys") or {}).items() if int(t) >= tb_weapons.TOYS and name in (None, r.get("name_en")))


def into(numbers, weapon, game, at=None):
    """the set with the weapon in it: in its toy's place, or as a new one (`at`: with that toy's number, so that the crates
    that build it still do)"""
    name, place, numbers = _name(weapon), weapon.get("place"), numbers or {}
    if place is not None:
        numbers = out_of(numbers, place, game)
        toy, n = place, game["toys"][place]["weapon"]
    else:
        numbers = out_of(numbers, at, game) if at is not None else copy.deepcopy(numbers)
        free = [k for k in range(tb_weapons.NEW) if tb_weapons.TOYS + k not in new_of(numbers)]
        if not free:
            raise ValueError(f"A battle has room for {tb_weapons.NEW} new weapons. Take one out first, or let this one replace a weapon of the game.")
        k = at - tb_weapons.TOYS if at is not None else free[0]
        toy, n = tb_weapons.TOYS + k, tb_weapons.WEAPONS + k
    base = game["weapons"][weapon["base"]]
    record = {f: base[f] for f in tb_weapons.WEAPON_FIELDS if base.get(f) is not None} if place is not None else {"like": weapon["base"]}
    record.update({f: v for f, v in (weapon.get("weapon") or {}).items() if place is not None or base.get(f) != v})
    folder = record.get("model_folder", base["model_folder"])
    fires, was = weapon.get("fires", base["shot"]), game["shots"][weapon.get("fires", base["shot"])]
    changes = {f: v for f, v in (weapon.get("shot") or {}).items() if was.get(f) != v}
    own = fires != base["shot"] or folder != base["model_folder"]      # a shot of its own flies with the model of the one it is like
    if changes and not own and was["weapons"] == [n] and str(fires) not in (numbers.get("shots") or {}) and not any(s["child_shot"] == fires for s in game["shots"]):
        record["shot"] = fires      # it changes itself: nobody else fires that one
        numbers.setdefault("shots", {})[str(fires)] = changes
    elif changes or own:
        record["shot"] = _own_shot(numbers)
        numbers.setdefault("shots", {})[str(record["shot"])] = {"like": fires, **changes}
    else:
        record["shot"] = fires      # the game's own: with all that its code ties to that number, as a rocket's smoke
    looks = weapon.get("looks") or {}
    look, flies = looks.get(str(folder)) or {}, game["shots"][changes.get("model_like", fires)].get("flies")
    colors = {a: b for a, b in (look.get("colors") or {}).items() if a != b}
    if colors:
        record["hd_colors"] = colors
    for field, key in (("hd_models", "models"), ("hd_textured", "textured")):
        drawings = {**((looks.get(f"s{flies}") or {}).get(key) or {}), **(look.get(key) or {})}
        if drawings:
            record[field] = drawings
    numbers.setdefault("weapons", {})[str(n)] = record
    picture = weapon.get("icon")
    toys = numbers.setdefault("toys", {})[str(toy)] = {**dict.fromkeys(tb_weapons.TOY_NAMES, name),
                                                       "icon": game["toys"][base["toys"][0]]["icon"] if picture is None else picture}
    if weapon.get("icon_png"):
        toys["icon_png"] = icon(weapon["icon_png"])
    if place is None:
        toys["weapon"] = n
    numbers = tb_weapons.tidy(numbers, game)
    tb_weapons.check(numbers)
    return numbers


# ---- the player's weapons and a map's own set ----
def _as_it_is(numbers, toy, game):
    """what a set says of a toy's weapon, whatever number its shot has there"""
    record = (numbers.get("toys") or {}).get(str(toy)) or {}
    n = record.get("weapon", game["toys"].get(toy, {}).get("weapon"))
    weapon = dict((numbers.get("weapons") or {}).get(str(n)) or {})
    shot = weapon.get("shot")
    if shot is not None and shot >= tb_weapons.SHOTS:
        weapon["shot"] = "its own"
    return record, weapon, (numbers.get("shots") or {}).get(str(shot))


def in_map(numbers, weapons, game):
    """a map's weapons that are not the game's, then the player's that it has not: [{"id": None when it is not among the
    player's (by its name), "name", "png", "picture": the toy whose picture it has without one, "place", "toy": which one it
    is in the map or None, "changed": the player's is not as the map has it}]"""
    numbers, rows, left = tb_weapons.tidy(numbers or {}, game), [], list(weapons)
    by_icon = {}
    for t in sorted(game["toys"]):
        by_icon.setdefault(game["toys"][t]["icon"], t)

    def row(name, png, icon_, place, **more):
        return {"name": name, "png": png, "picture": by_icon.get(icon_), "place": place, **more}
    for toy, record in sorted(((int(t), r) for t, r in (numbers.get("toys") or {}).items()), reverse=True):
        place = toy if toy < tb_weapons.TOYS else None
        mine = next((w for w in left if w["name"] == record.get("name_en") and w.get("place") == place), None)
        if mine:
            left.remove(mine)
        changed = bool(mine) and _as_it_is(into(numbers, mine, game, None if place is not None else toy), toy, game) != _as_it_is(numbers, toy, game)
        icon_ = record.get("icon", game["toys"].get(toy, {}).get("icon"))
        name = record.get("name_en") or game["toys"].get(toy, {}).get("name_en", "")
        rows.append(row(name, record.get("icon_png"), icon_, place, id=mine["id"] if mine else None, toy=toy, changed=changed))
    for w in left:
        icon_ = w.get("icon")
        if icon_ is None:
            icon_ = game["toys"][game["weapons"][w["base"]]["toys"][0]]["icon"]
        rows.append(row(w["name"], w.get("icon_png"), icon_, w.get("place"), id=w["id"], toy=None, changed=False))
    return rows


def change_map(numbers, weapons, game, id_, without):
    """a map's set with the player's weapon `id_` in it, or None for none, and without the one that is toy `without` there (the
    same weapon: brought up to date, with its number). {"numbers", "toy": the one it is now, "instead": the game's toy for the
    crates that built the one taken out}"""
    numbers = numbers or {}
    tb_weapons.check(numbers)
    toy = instead = None
    if without is not None and id_ is None:
        n = ((numbers.get("toys") or {}).get(str(without)) or {}).get("weapon")
        like = ((numbers.get("weapons") or {}).get(str(n)) or {}).get("like")
        if like is not None:
            instead = game["weapons"][like]["toys"][0]
        numbers = out_of(numbers, without, game)
    if id_ is not None:
        weapon = next((w for w in weapons if w["id"] == id_), None)
        if weapon is None:
            raise ValueError("This weapon is not among yours any more.")
        had = new_of(numbers)
        numbers = into(numbers, weapon, game, without if weapon.get("place") is None else None)
        toy = weapon.get("place")
        if toy is None:
            toy = without if without is not None else next(t for t in new_of(numbers) if t not in had)
    return {"numbers": numbers, "toy": toy, "instead": instead}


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
        while os.path.exists(_path(sets, weapon["id"])) or os.path.exists(os.path.join(sets, weapon["id"] + ".tbweapons")):
            weapon["id"], n = f"{stem}-{n}", n + 1
    if weapon.get("icon_png"):
        weapon["icon_png"] = icon(weapon["icon_png"])
    path = _path(sets, weapon["id"])
    text = json.dumps(weapon, indent=1)
    if len(text) > MAX_FILE:
        raise ValueError("The weapon is larger than 4 MB. Take away some of its pictures or 3D files.")
    with open(path + ".tmp", "w", encoding="utf-8") as f:
        f.write(text)
    os.replace(path + ".tmp", path)
    # and as a weapon set of its own, that the launcher lists and the game plays with
    tb_weapons.write_set(sets, weapon["name"], "", into({}, weapon, game), weapon["id"] + ".tbweapons")
    return weapon


def delete(sets, id_):
    os.remove(_path(sets, id_))
    if os.path.exists(os.path.join(sets, id_ + ".tbweapons")):
        os.remove(os.path.join(sets, id_ + ".tbweapons"))


def set_of(weapons, game):
    """one set with all of these weapons; ValueError when two want one place"""
    numbers, had = {}, {}
    for w in weapons:
        toy = w.get("place")
        if toy is not None and toy in had:
            raise ValueError(f"{had[toy]} and {w['name']} take the same place in the crates: choose another for one of them.")
        numbers = into(numbers, w, game)
        had[toy] = w["name"]
    return numbers


# ---- a battle to try one ----
TRY_TOYS_OF = 1       # UZI 9MM: one red crate builds it with BATTLE SELECT's first toys. In the battle it builds the weapon to try: a
                      # battle loads the weapons of its toys alone, and one more is easy to make
_trying = None        # the game started last


def hd_off(run):
    """the game's settings have the HD graphics off, which a weapon of one's own needs"""
    try:
        with open(run.get("ini") or "", encoding="utf-8", errors="replace") as f:
            return not re.search(r"(?m)^\s*hd_graphics\s*=\s*(true|1|on|yes)\b", f.read())
    except OSError:
        return True


def try_it(run, folder, weapon, game):
    """Starts a battle on this PC with the weapon in the hands of the player's Buddies. run: what the launcher says of the game
    (TB_GAME_RUN, JSON): {"args": [the game, its disc...], "ini": its settings, "cwd"}. The battle has a copy of the
    settings, with the HD graphics on: the player's own stay as they are."""
    global _trying
    numbers = into({}, dict(weapon, place=None), game)      # as a new one, whatever it takes the place of in a map
    numbers["toys"] = {str(game["weapons"][TRY_TOYS_OF]["toys"][0]): numbers["toys"][str(tb_weapons.TOYS)]}
    tb_weapons.check(numbers)
    os.makedirs(folder, exist_ok=True)
    path, ini = os.path.join(folder, "try.tbweapons"), os.path.join(folder, "try.ini")
    with open(path, "wb") as f:
        f.write(tb_weapons.pack(weapon["name"], "", numbers))
    lines = []
    if run.get("ini") and os.path.exists(run["ini"]):
        with open(run["ini"], encoding="utf-8", errors="replace") as f:
            lines = [x for x in f.read().splitlines() if not re.match(r"\s*(hd_graphics|renderer|weapon_set|skip_intro)\s*=", x)]
    with open(ini, "w", encoding="utf-8") as f:
        f.write("\n".join([*lines, "hd_graphics = true", "renderer = hardware", "skip_intro = true", ""]))
    if _trying and _trying.poll() is None:      # one at a time: the one before was started here too
        _trying.terminate()
        try:
            _trying.wait(5)
        except subprocess.TimeoutExpired:
            _trying.kill()
            _trying.wait(5)
    with open(os.path.join(folder, "try.log"), "wb") as log:
        _trying = subprocess.Popen([*run["args"], "--battle-now", "players=1", "cpus=1", "map=0", "type=0", "toys=0", "limit=0",
                                f"give={tb_weapons.WEAPONS}"], cwd=run.get("cwd") or None, stdin=subprocess.DEVNULL,
                                   stdout=log, stderr=log, env={**os.environ, "TB_WEAPONS": path, "TB_INI": ini})
    try:
        _trying.wait(2)
    except subprocess.TimeoutExpired:
        return
    raise ValueError("The game closed at once. Start a battle from the launcher to see why, then try again.")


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
            made = lambda out: {"model": base64.b64encode(out).decode(), "axes": axes, "long": max(range(3), key=lambda k: box[1][k] - box[0][k])}
            if not files["png"]:
                return made(hd_arm_obj.drawing(parts, mesh, box, axes, scale, ink))
            with open(os.path.join(tmp, "model.png"), "wb") as f:
                f.write(files["png"])
            side = max(hd_arm_obj.read_png(os.path.join(tmp, "model.png"))[:2])
            tris = hd_textured_obj.laid(hd_textured_obj.with_normals(hd_model_files.read_obj(path)), box, axes, scale)
            if side > 1024:
                raise ValueError("The picture is larger than 1024 x 1024. Make it smaller first.")
            return made(hd_textured_obj.record(tris, hd_textured_obj.picture_only(files["png"]), ink))
        except (IndexError, AssertionError, OverflowError, RecursionError):
            raise ValueError("This model could not be read: an .obj with at most a few thousand faces works best.")
