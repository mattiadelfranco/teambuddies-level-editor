"""tb_scene.py - a level's own HD models: the hd/ folder of its edit, and of its .tbmap (the port's docs/TBMAP_FORMAT.md, "hd/").

hd/<name>.tbht is a model with its picture, made from a file of Blender or another 3D program (hd_scene_model.py, the
port's own tool). hd/models.json says which of the level's objects are seen as one ("instead_of") and where models stand
as decorations ("placed"). They change what is seen with the HD graphics and nothing else.

A model taken off the level is set aside in the edit's folder (OUT behind its name), not removed: Undo can bring it back
after a save. Packages take only what is not set aside.
"""
import json
import os
import re
import struct
import tempfile

import hd_model_files
import hd_scene_model
import hd_textured_obj

FOLDER, LIST, MODEL, OUT = "hd", "models.json", ".tbht", ".out"
NAME = r"[a-z0-9][a-z0-9_-]{0,39}"
IN_PACKAGE = rf"hd/(models\.json|{NAME}\.tbht)"      # what is taken from a package, and put in one
# what the port takes (its runtime/tbmap.h and hd_scene.cpp)
MAX_FILES = 256                    # models.json is one of them
MAX_BYTES = hd_scene_model.MAX_BYTES
MAX_PLACED = 8192
MAX_SIDE = 120                     # squares of the largest map
SIZES, TURNS, UPS, SHADOWS = (0.01, 64), (-360, 360), (-64, 64), (0, 1)
MAX_ALL = 28 << 20                 # all of them together: a package is at most 32 MB, the level with it
MAX_UPLOAD = 64 << 20              # a file to make a model from
HEIGHTS = (0.05, 60)               # squares


def about(record):
    """{"triangles", "size": width, height, depth in squares} of a model's bytes; None: they are not one"""
    head = struct.calcsize(hd_textured_obj.HEADER)
    if len(record) < head or len(record) > MAX_BYTES:
        return None
    magic, version, _, _, _, _, points, corners, picture, *box = struct.unpack_from(hd_textured_obj.HEADER, record)
    corner = 2 if points <= hd_textured_obj.SHORT_CORNERS else 4
    whole = head + points * struct.calcsize(hd_textured_obj.POINT) + corners * corner + picture
    if magic != hd_textured_obj.MAGIC or version != hd_textured_obj.VERSION or whole != len(record):
        return None
    return {"triangles": corners // 3, "size": [round(v / hd_scene_model.SQUARE, 3) for v in box[3:]]}


def _number(entry, key, limits, usual):
    value = entry.get(key, usual)
    if isinstance(value, bool) or not isinstance(value, (int, float)) or not limits[0] <= value <= limits[1]:
        raise ValueError(f"{key}: a number from {limits[0]} to {limits[1]}")
    return round(value, 3)


def _pose(entry, models):
    """how a model stands, without what is as usual"""
    if entry.get("model") not in models:
        raise ValueError(f"there is no model {str(entry.get('model'))[:40]}")
    out = {"model": entry["model"]}
    for key, limits, usual in (("size", SIZES, 1), ("turn", TURNS, 0), ("up", UPS, 0)):
        value = _number(entry, key, limits, usual)
        if value != usual:
            out[key] = value
    return out


def _instead(entry, models):
    name = entry.get("object")
    if not isinstance(name, str) or not 0 < len(name) <= 64:
        raise ValueError("object: the name of one of the level's objects")
    return {"object": name, **_pose(entry, models)}


def _placed(entry, models):
    at = entry.get("at")
    if not isinstance(at, list) or len(at) != 2:
        raise ValueError("at: two numbers")
    out = {"at": [_number({"at": v}, "at", (0, MAX_SIDE), 0) for v in at], **_pose(entry, models)}
    shadow = _number(entry, "shadow", SHADOWS, 0)
    return {**out, "shadow": shadow} if shadow else out


def tidy(scene, models, strict=True):
    """the two lists as the port reads them, on these models. strict: ValueError at the first wrong entry, else it is left out"""
    out = {}
    for key, read in (("instead_of", _instead), ("placed", _placed)):
        out[key] = []
        entries = scene.get(key) if isinstance(scene, dict) else None
        for entry in entries if isinstance(entries, list) else []:
            try:
                out[key].append(read(entry if isinstance(entry, dict) else {}, models))
            except ValueError:
                if strict:
                    raise
    if len(out["placed"]) > MAX_PLACED:
        if strict:
            raise ValueError(f"a level has room for {MAX_PLACED} decorations")
        del out["placed"][MAX_PLACED:]
    return out


def _models(folder):
    """{name: what about() says, with its bytes} of the models in an edit's hd/ folder"""
    hd, out = os.path.join(folder, FOLDER), {}
    for file in sorted(os.listdir(hd)) if os.path.isdir(hd) else []:
        name, kind = os.path.splitext(file)
        if kind != MODEL or not re.fullmatch(NAME, name):
            continue
        with open(os.path.join(hd, file), "rb") as f:
            record = f.read(MAX_BYTES + 1)
        said = about(record)
        if said:
            out[name] = {**said, "bytes": len(record)}
    return out


def level_scene(folder):
    """what the page is given of a level: {"models": {name: about}, "instead_of", "placed"}"""
    models = _models(folder)
    try:
        with open(os.path.join(folder, FOLDER, LIST), encoding="utf-8") as f:
            scene = json.load(f)
    except (OSError, ValueError, RecursionError):
        scene = {}
    return {"models": models, **tidy(scene, models, strict=False)}


def model(folder, name):
    """a model's bytes, also of one that is set aside"""
    if not re.fullmatch(NAME, name):
        raise ValueError("not a model's name")
    path = os.path.join(folder, FOLDER, name + MODEL)
    with open(path if os.path.exists(path) else path + OUT, "rb") as f:
        return f.read()


def save(folder, scene):
    """the page's lists into the edit, and only the models it names ("models") on the level"""
    hd = os.path.join(folder, FOLDER)
    names = list(scene.get("models") or [])
    here = {f for f in os.listdir(hd)} if os.path.isdir(hd) else set()
    for name in names:
        if not isinstance(name, str) or not re.fullmatch(NAME, name) or not here & {name + MODEL, name + MODEL + OUT}:
            raise ValueError(f"there is no model {str(name)[:40]}")
    lists = tidy(scene, set(names))      # before anything is changed
    if not here and not names:
        return
    for file in here:
        name, kept = file.split(".")[0], file.endswith(MODEL)
        if kept and name not in names:
            os.replace(os.path.join(hd, file), os.path.join(hd, file + OUT))
        elif file.endswith(MODEL + OUT) and name in names and name + MODEL not in here:
            os.replace(os.path.join(hd, file), os.path.join(hd, name + MODEL))
    path = os.path.join(hd, LIST)
    if names:
        with open(path, "w", encoding="utf-8") as f:
            json.dump(lists, f, indent=1)
    elif os.path.exists(path):
        os.remove(path)


def free_name(folder, title):
    """a model's name from what the player calls it, that none in the folder has"""
    want = re.sub(r"[^a-z0-9]+", "-", title.lower()).strip("-")[:32].strip("-") or "model"
    hd, name, n = os.path.join(folder, FOLDER), want, 1
    while any(os.path.exists(os.path.join(hd, name + MODEL + more)) for more in ("", OUT)):
        n += 1
        name = f"{want}-{n}"
    return name


def made_from(files, height, outline=True):
    """a model's bytes from the files of a 3D program: {"glb"} or {"obj", "png"}, as high as `height` squares"""
    if not HEIGHTS[0] <= height <= HEIGHTS[1]:
        raise ValueError(f"the height goes from {HEIGHTS[0]} to {HEIGHTS[1]} squares")
    with tempfile.TemporaryDirectory() as tmp:
        for kind, data in files.items():
            with open(os.path.join(tmp, "model." + kind), "wb") as f:
                f.write(data)
        path = lambda kind: os.path.join(tmp, "model." + kind)
        try:
            triangles, png = hd_model_files.read_model(path("glb")) if "glb" in files else hd_model_files.read_model(path("obj"), path("png"))
            if len(triangles) > hd_scene_model.MOST_TRIANGLES:
                raise ValueError(f"the model has {len(triangles):,} triangles, and the game takes {hd_scene_model.MOST_TRIANGLES:,}: in Blender, "
                                 "the Decimate modifier makes them fewer")
            laid = hd_scene_model.on_the_ground(hd_textured_obj.with_normals(triangles), height)
            record = hd_textured_obj.record(laid, hd_scene_model.picture_of(png), outline)
        except (KeyError, IndexError, TypeError, AttributeError, struct.error, OverflowError, RecursionError):
            raise ValueError("the file is damaged, or not one this can read")
    if len(record) > MAX_BYTES:
        raise ValueError(f"the model with its picture is {len(record) / (1 << 20):.1f} MB, and the game takes {MAX_BYTES >> 20}: use a smaller picture")
    return record


def add(folder, title, files, height, outline=True):
    """a new model in the edit, not on the level before the page saves it: {"name", about}"""
    if "glb" not in files and not {"obj", "png"} <= set(files):
        raise ValueError("choose a .glb file, or an .obj together with its .png picture")
    if sum(len(b) for b in files.values()) > MAX_UPLOAD:
        raise ValueError(f"the file is bigger than {MAX_UPLOAD >> 20} MB")
    models = _models(folder)
    if len(models) >= MAX_FILES - 1:
        raise ValueError(f"a map has room for {MAX_FILES - 1} models")
    record = made_from(files, height, outline)
    if sum(m["bytes"] for m in models.values()) + len(record) > MAX_ALL:
        raise ValueError(f"the map's models would be more than {MAX_ALL >> 20} MB together, too much for one map: use smaller pictures, or take one off")
    name = free_name(folder, title)
    os.makedirs(os.path.join(folder, FOLDER), exist_ok=True)
    with open(os.path.join(folder, FOLDER, name + MODEL), "wb") as f:
        f.write(record)
    return {"name": name, **about(record), "bytes": len(record)}


# ---------------------------------------------------------------- packages
def of_package(z):
    """the hd/ files of an open .tbmap that the port would read: [(their place, bytes)]"""
    names = [n for n in z.namelist() if re.fullmatch(IN_PACKAGE, n) and z.getinfo(n).file_size <= MAX_BYTES][:MAX_FILES]
    return [(n, z.read(n)) for n in names]


def for_package(folder):
    """the level's hd/ files for its .tbmap: [(their place, path)]"""
    hd = os.path.join(folder, FOLDER)
    files = sorted(os.listdir(hd)) if os.path.isdir(hd) else []
    return [(f"{FOLDER}/{f}", os.path.join(hd, f)) for f in files if re.fullmatch(IN_PACKAGE, f"{FOLDER}/{f}")]
