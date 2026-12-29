"""tb_hold.py - how a Buddy holds a weapon, for the Weapon workshop's picture (web/js/weaponview.js).

A Buddy (BUDDY.LOD) and a weapon (the .LOD of its folder) are models of the same bones, by name: the weapon's has every
bone where the Buddy that holds it has it, and a mesh only on those the weapon is on (the hand, for some the back too).
Each part's place is two words of its header (tb_lod.part_transform). The folder's WEAP_n.PAD has the same two words for
each of its bones in each frame of the movement of firing, so the Buddy, posed, is each of its parts at the place of the
bone of its name. Nothing is kept: read from the player's disc while the editor runs.
"""
import base64
import os
import struct

import tb_lod

BUDDY = 1005                 # DAT entry of the plain Buddy
FIRST_FOLDER = 1058          # weapon folder n: DAT entry 1058 + n
ROWS = {1: (58, 59, 15, 52, 64, 65, 56, 57), 2: (23, 61, 8, 60, 20, 79, 75, 76), 3: (14, 77, 21, 70, 71, 72, 42), 4: (22, 80),
        5: (10, 66), 6: (16, 74, 3, 73), 7: (18, 78, 19, 69), 8: (9,)}      # the port's GAME 801031C4; the others have the first
ROW = {n: row for row, all_ in ROWS.items() for n in all_}


def mesh_hash(d, at):
    """the hash the HD look knows a mesh by (the port's hd_model.cpp)"""
    h = 2166136261
    for _ in range(4096):
        w = struct.unpack_from("<I", d, at)[0]
        n = 1 if not w else 10 if not w >> 31 else 3 if w >> 30 & 1 else 1
        for _ in range(n):
            h = (h ^ struct.unpack_from("<I", d, at)[0]) * 16777619 & 0xFFFFFFFF
            at += 4
        if not w:
            break
    return h


def shape_of(d, h, end):
    """the number of a part's shape, None: it has none. Of a model that is only its measures it is there, in the mesh's place"""
    if tb_lod.is_measured(d):
        return struct.unpack_from("<I", d, h + 68)[0] or None
    return mesh_hash(d, h + 72) if end - h - 72 > 4 else None


def _name(b):
    return b.split(b"\0")[0].decode("latin-1")


def parts(d):
    """the parts of a model in its finest form: [(name, where its header is, where it ends)]"""
    best, o = [], 0x24
    for _ in range(struct.unpack_from("<I", d, 0x20)[0] & 0xFFFF):
        while o + 4 <= len(d) and not struct.unpack_from("<I", d, o)[0]:
            o += 4
        count, form = struct.unpack_from("<I", d, o + 4)[0] >> 16, []
        o += 40
        for _ in range(count):
            h = o + 4
            end = h + 72 + (0 if tb_lod.is_measured(d) else struct.unpack_from("<I", d, h + 68)[0])
            form.append((_name(d[h + 36:h + 64]), h, end))
            o = end
        size = lambda f: sum(end - h for _, h, end in f)
        if size(form) > size(best):
            best = form
    return best


def _alone(d, h, end):
    """a model of one part only, at its own origin: what hdmodels.wasm draws it from"""
    form = bytearray(d[0x24:0x24 + 40])
    struct.pack_into("<I", form, 4, struct.unpack_from("<I", form, 4)[0] & 0xFFFF | 1 << 16)
    head = d[:0x20] + struct.pack("<I", struct.unpack_from("<I", d, 0x20)[0] & 0xFFFF0000 | 1)
    return head + bytes(form) + d[h - 4:h] + b"\0" * 8 + d[h + 8:end] + b"\0" * 4


def place(w0, w1):
    """a part's place as the page has it, in tiles and y up: nine numbers of its turn, row by row, then its offset"""
    m, t = tb_lod.part_transform(w0, w1)
    sign = (1, -1, 1)
    return [round(sign[r] * sign[c] * m[r][c], 5) for r in range(3) for c in range(3)] + [round(sign[r] * t[r] / 512, 5) for r in range(3)]


def frames(d):
    """a .PAD: [{bone: place}] frame by frame"""
    if d[:4] != b"PAD0":
        return []
    count, bones = struct.unpack_from("<2H", d, 4)
    out = [{} for _ in range(count)]
    for b in range(bones):
        at = 8 + b * (32 + count * 8)
        name = _name(d[at:at + 32])
        for f in range(count):
            out[f][name] = place(*struct.unpack_from("<2I", d, at + 32 + f * 8))
    return out


def firing(all_):
    """the frames of one shot: from the first until every bone is where it began (what follows is the Buddy hit or jumping)"""
    if not all_:
        return []
    off = [max(abs(a - b) for bone in all_[0] for a, b in zip(f[bone], all_[0][bone])) for f in all_]
    moved = next((i for i, o in enumerate(off) if o > 0.02), len(off))
    end = next((i for i in range(moved, len(off)) if off[i] < 0.02), len(off))
    return all_[:end]


def _read(folder, name):
    with open(os.path.join(folder, name), "rb") as f:
        return f.read()


def _model(folder, names):
    """[{name, place, hash, model}] of a folder's largest model; model only for a part with a mesh"""
    d = max((_read(folder, n) for n in names), key=len)
    out = []
    for name, h, end in parts(d):
        part = {"name": name, "place": place(*struct.unpack_from("<2I", d, h))}
        shape = shape_of(d, h, end)
        if shape is not None:
            part.update(hash=f"{shape:08X}", model=base64.b64encode(_alone(d, h, end)).decode())
        out.append(part)
    return out


def _tims(folder):
    return [[n, base64.b64encode(_read(folder, n)).decode()] for n in sorted(os.listdir(folder)) if n.endswith(".TIM")]


def _shared(bind, row):
    """MULTI2.TIM, the picture the disc's weapon models share, with one of its rows of colours in the first one's place:
    which row a weapon has is fixed in the game's code by its number (ROWS)"""
    d = bytearray(_read(os.path.join(bind, "0000"), "MULTI2.TIM"))
    if d[:4] == b"\x10\0\0\0" and 0 < row < struct.unpack_from("<H", d, 18)[0]:
        d[20:52] = d[20 + row * 32:52 + row * 32]
    return ["MULTI2.TIM", base64.b64encode(bytes(d)).decode()]


def buddy(bind):
    folder = os.path.join(bind, f"{BUDDY:04d}")
    return {"parts": _model(folder, [n for n in os.listdir(folder) if n.endswith(".LOD")]), "tims": _tims(folder)}


def weapon(bind, folder, number=0):
    """{"parts", "tims", "frames"} of a weapon folder, in the colours of the weapon of that number"""
    path = os.path.join(bind, f"{FIRST_FOLDER + folder:04d}")
    names = sorted(os.listdir(path))
    lods = [n for n in names if n.endswith(".LOD") and not n.startswith("P_")]
    if not lods:
        raise ValueError("no model in that folder")
    pads = [n for n in names if n.startswith("WEAP_") and n.endswith(".PAD")]
    return {"parts": _model(path, lods), "tims": _tims(path) + [_shared(bind, ROW.get(number, 0))],
            "frames": firing(frames(_read(path, pads[0]))) if pads else []}


def shot(bind, folder):
    """{"parts", "tims"} of what the weapon of a folder fires, as it flies"""
    path = os.path.join(bind, f"{FIRST_FOLDER + folder:04d}")
    lods = sorted(n for n in os.listdir(path) if n.startswith("P_") and n.endswith(".LOD"))
    if not lods:
        raise ValueError("its shot has no model")
    return {"parts": _model(path, lods[:1]), "tims": _tims(path) + [_shared(bind, 0)]}
