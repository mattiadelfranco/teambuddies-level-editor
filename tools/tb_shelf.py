"""The maps that the editor made, by an AI (tb_ai.py) or at random (tb_randommap.py): a folder each in DATA/ai-maps/, on the player's
computer (with a disc they hold its data), with the package, its pictures from above and the plan it was drawn from.
"""
import hashlib
import json
import os
import re
import secrets
import shutil
import time
import zipfile

from tb_paths import DATA

SHELF = os.path.join(DATA, "ai-maps")
MADE = os.path.join(SHELF, "given.json")    # a custom map's id: the code of the map it was given
KEEP = 60            # maps kept, the newest


class Problem(Exception):
    """something that whoever asked can put right, in words"""


def stored(path, value=None):
    """reads a JSON file ({} none), or writes it"""
    if value is None:
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".new", "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=1)
    os.replace(path + ".new", path)
    return value


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "map"


def folder(code):
    if not re.fullmatch(r"[0-9a-f]{8}", str(code)):
        raise Problem(f"no map {code!r}: use the code draw_level gave")
    return os.path.join(SHELF, code)


def info(code):
    try:
        with open(os.path.join(folder(code), "info.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        raise Problem(f"the map {code} is not here any more: draw it again") from None


def small_picture(code):
    with open(os.path.join(folder(code), "small.jpg"), "rb") as f:
        return f.read()


def forget(path):
    """a folder that write() did not finish"""
    shutil.rmtree(path, ignore_errors=True)


def shelf():
    """every map kept: [(code, info)], the newest first"""
    out = []
    for c in os.listdir(SHELF) if os.path.isdir(SHELF) else []:
        if re.fullmatch(r"[0-9a-f]{8}", c):
            try:
                out.append((c, info(c)))
            except Problem:
                pass
    return sorted(out, key=lambda t: -t[1].get("at", 0))


def write(path, canvas, kit, plan, notes, bad, now, **more):
    """a drawn map as a folder of the shelf's: the package (none when something is wrong with it), its pictures from above and
    info.json. more: what else info.json is to say"""
    from levelgen import save
    os.makedirs(path, exist_ok=True)
    name = plan.get("name") or "New map"
    if not bad:
        save.package(canvas, kit, os.path.join(path, "map.tbmap"), name, "unknown", f"new.{slug(name)}",
                     plan.get("about", ""), plan["goal"], plan)
    im = save.preview(canvas, kit, save.dots(plan.get("size", 64))).convert("RGB")
    im.save(os.path.join(path, "large.jpg"), quality=88)
    im.resize((512, 512)).save(os.path.join(path, "small.jpg"), quality=88)
    stored(os.path.join(path, "info.json"), {**more, "plan": plan, "bad": bad, "notes": notes, "at": time.time(), "name": name,
                                            "enemy": [round(v, 1) for v in now["enemy"] if v != float("inf")]})


def adopt(path):
    """a folder that write() made onto the shelf, in place of the oldest maps; its code"""
    code = secrets.token_hex(4)
    os.makedirs(SHELF, exist_ok=True)
    os.replace(path, folder(code))
    in_use = {v.get("code") for v in stored(MADE).values()}
    for old, _ in shelf()[KEEP:]:
        if old not in in_use:
            shutil.rmtree(folder(old), ignore_errors=True)
    return code


def keep(*map_and_more):
    """a drawn map onto the shelf (write()'s arguments after the folder); its code"""
    path = os.path.join(SHELF, "new-" + secrets.token_hex(4))
    write(path, *map_and_more)
    return adopt(path)


def _with_manifest(src, out, change):
    """a package with other things in its manifest; the new manifest"""
    with zipfile.ZipFile(src) as z, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as o:
        man = {**json.loads(z.read("manifest.json")), **change}
        o.writestr("manifest.json", json.dumps(man, indent=2, ensure_ascii=False))
        for n in z.namelist():
            if n != "manifest.json":
                o.writestr(n, z.read(n))
    return man


def package_as(code, out, ident="", name="", author="", graphics=""):
    """the map's package under another id, name or author, for other graphics"""
    src = os.path.join(folder(code), "map.tbmap")
    if not os.path.exists(src):
        raise Problem(f"the map {code} has no finished drawing")
    return _with_manifest(src, out, {k: v for k, v in (("id", ident), ("name", name), ("author", author), ("graphics", graphics)) if v})


def describe(path, words):
    """a package with this description"""
    _with_manifest(path, path + ".new", {"description": words})
    os.replace(path + ".new", path)


def level_mark(files):
    """what tells whether a map was changed after it was given: its ground and places. files: {name: bytes}"""
    h = hashlib.sha256()
    for end in (".PLD", ".PND"):
        for n in sorted(files):
            if n.upper().endswith(end):
                h.update(files[n])
    return h.hexdigest()[:16]


def package_mark(path):
    import tb_tbmap
    with tb_tbmap.open_package(path) as z:
        return level_mark({n: z.read(n) for n in z.namelist()})


def given(ident, code, mark):
    """remembers which drawing a custom map was given"""
    stored(MADE, {**stored(MADE), ident: {"code": code, "mark": mark}})


def not_given(ident):
    """a new custom map can have the id of one that is no longer there: it was given nothing yet"""
    all_given = stored(MADE)
    if all_given.pop(ident, None):
        stored(MADE, all_given)


def made_here(now):
    """(code, was it changed by hand since) of a custom map, {"id", "mark"}; ("", False) when it was not made here"""
    was = stored(MADE).get(now.get("id", ""), {})
    code = was.get("code", "")
    if not code or not os.path.exists(os.path.join(SHELF, code, "info.json")):
        return "", False
    return code, now.get("mark") != was.get("mark")
