"""tb_padart.py - a stacking pad and its picture are one thing.

A pad is two pieces of data in the level: its record (PLD block 0: where a team stacks its crates) and the picture
painted on the ground under it, the 2x2 tiles of the coloured square with its arrows (PND tiles) with the animation
entries the game recolours with the team's colour. The game keeps no link between them: a record without the picture
is a pad nobody can see, a picture without the record is a pad where nothing works. settle() puts them together again:
every pad gets its picture where it is missing, and a picture with no pad is painted over with the ground around it.

What a pad looks like is read from the game's own level the map was made from (source()), so the tiles are the ones of
its atlas. Two of the story's levels paint no pads (Ewe Fiend, Bossa Nova): there nothing is known and nothing done.
"""
import glob
import json
import os
import struct
from collections import Counter

REC = 28                      # bytes of a tile's record
QUAD = (0, 1, 64, 65)         # the 2x2 tiles of a pad's picture, from its first one
ANIM = 131072                 # the animation tables start here after the tiles (the engine keeps 32 B a tile)


def anim_desc(d, off_tiles):
    """(offset of the animation entries' count, count), or None when the tables can't be read"""
    anim = off_tiles + ANIM
    if anim + 2 > len(d):
        return None
    n1 = struct.unpack_from("<h", d, anim)[0]
    o2 = anim + 2 + max(n1, 0) * 12
    if not (0 <= n1 < 2000 and o2 + 2 <= len(d)):
        return None
    n2 = struct.unpack_from("<H", d, o2)[0]
    if n2 > 2000 or o2 + 2 + n2 * 16 > len(d):
        return None
    return o2, n2


def tiles_offset(d):
    """where a PND's 64x64 tiles start"""
    n_names, n_inst = struct.unpack_from("<2H", d, 4)
    off_extra = 12 + n_names * 32 + n_inst * 20
    return off_extra + 2 + struct.unpack_from("<H", d, off_extra)[0] * 20 + 65 * 65 * 2


def pad_tiles(pld):
    """per pad of a PLD (block 0), the first tile of its 2x2 picture; None: off the tile grid or the map"""
    o = struct.unpack_from("<I", pld, 8)[0] + 8
    n = min(struct.unpack_from("<I", pld, o)[0], 16)
    out = []
    for i in range(n):
        x, z = struct.unpack_from("<2h", pld, o + 4 + i * 8)
        on_grid = x % 512 == 256 and z % 512 == 256 and all(-16384 < v < 16384 - 512 for v in (x, z))
        out.append((z + 16384) // 512 * 64 + (x + 16384) // 512 if on_grid else None)
    return out


def _entries(d, off_tiles):
    """tile -> its first animation entry (16 bytes)"""
    al = anim_desc(d, off_tiles)
    out = {}
    for i in range(al[1] if al else 0):
        r = bytes(d[al[0] + 2 + i * 16:al[0] + 18 + i * 16])
        out.setdefault(struct.unpack_from("<H", r)[0], r)
    return out


class PadArt:
    """The pads' picture in one of the game's levels: per painted pad its 4 tiles ("recs"), their animation entries
    ("anim", None: a still picture, the stadiums' ball pads) and those entries' frames ("frames")"""

    def __init__(self, pnd, pld):
        off = tiles_offset(pnd)
        ent = _entries(pnd, off)
        pads = pad_tiles(pld)
        recs = {i: [bytes(pnd[off + (t + q) * REC:off + (t + q + 1) * REC]) for q in QUAD]
                for i, t in enumerate(pads) if t is not None}
        self.pads = {}        # pad number in that level -> {"recs", "anim", "frames"}
        self.bare = set()     # its pads (first tile) the game itself leaves without a picture
        for i, r in recs.items():
            anim = [ent.get(pads[i] + q) for q in QUAD]
            if all(a and a[2] == 1 for a in anim):
                runs = [struct.unpack_from("<I", a, 12)[0] for a in anim]
                size = [struct.unpack_from("<H", a, 8)[0] for a in anim]
                at = off + ANIM + 2
                self.pads[i] = {"recs": r, "anim": anim,
                                "frames": [bytes(pnd[at + s * 12:at + (s + n) * 12]) for s, n in zip(runs, size)]}
        if not self.pads and len(recs) == len(pads) >= 2 and len({tuple(x[:7] for x in r) for r in recs.values()}) == 1:
            self.pads = {i: {"recs": r, "anim": None, "frames": None} for i, r in recs.items()}
        self.bare = {pads[i] for i in recs if i not in self.pads}
        self.looks = [{p["recs"][k][:7] for p in self.pads.values()} for k in range(4)]   # texture, not colour

    def painted(self, tiles, t, off=0):
        """is the picture on the 2x2 tiles from t (tiles: bytes with the tile records from off)?"""
        return bool(self.pads) and all(bytes(tiles[off + (t + q) * REC:off + (t + q) * REC + 7]) in self.looks[k]
                                       for k, q in enumerate(QUAD))

    def for_pad(self, i):
        """the picture for pad i: the same pad's in the game's level (its colour), else the first painted one's"""
        return self.pads.get(i) or next(iter(self.pads.values()))


def _ground(d, off, t):
    """the most common tile around the 4x4 block at whose centre the 2x2 from t is: the local ground"""
    x0, z0 = t % 64 - 1, t // 64 - 1
    around = [bytes(d[off + (z * 64 + x) * REC:off + (z * 64 + x + 1) * REC])
              for z in range(z0 - 1, z0 + 5) for x in range(x0 - 1, x0 + 5)
              if not (x0 <= x < x0 + 4 and z0 <= z < z0 + 4) and 0 <= x < 64 and 0 <= z < 64]
    return Counter(around).most_common(1)[0][0]


def settle(d, pads, art, bare_ok=(), was=()):
    """Pads and pictures together in a PND (bytearray, changed in place): pads = pad_tiles() of its PLD; bare_ok: pads
    (first tiles) left without a picture on purpose; was: the pads before an edit, whose picture may be there in part
    (painted over by hand, then the pad moved). A level where all is well is left byte for byte. True: changed."""
    if not art.pads:
        return False
    off = tiles_offset(d)
    here = {t for t in pads if t is not None}
    own = {t + q for t in here for q in QUAD}
    before = bytes(d)
    # a picture with no pad (left by a copy, or by a pad taken away)
    gone = set()
    for t in range(63 * 64):
        cells = {t + q for q in QUAD}
        if t % 64 < 63 and not cells & (own | gone) and art.painted(d, t, off):
            fill = _ground(d, off, t)
            for c in cells:
                d[off + c * REC:off + (c + 1) * REC] = fill
            gone |= cells
    for t in was:
        rest = [t + q for k, q in enumerate(QUAD) if t is not None and t + q not in own
                and bytes(d[off + (t + q) * REC:off + (t + q) * REC + 7]) in art.looks[k]]
        if rest:
            fill = _ground(d, off, t)
            for c in rest:
                d[off + c * REC:off + (c + 1) * REC] = fill
            gone |= set(rest)
    if gone:
        _drop_entries(d, off, gone)
    # a pad with no picture, or one that has lost its animation (the game colours it for the team through that)
    for i, t in enumerate(pads):
        if t is None or t in bare_ok:
            continue
        ent = _entries(d, off)
        painted = art.painted(d, t, off)
        src = art.for_pad(i)
        if painted and (src["anim"] is None or all(ent.get(t + q, b"\0\0\0")[2] == 1 for q in QUAD)):
            continue
        if not painted:
            for q, rec in zip(QUAD, src["recs"]):
                d[off + (t + q) * REC:off + (t + q + 1) * REC] = rec
        _drop_entries(d, off, {t + q for q in QUAD})   # water, or half of the pad's own
        if src["anim"]:
            _add_entries(d, off, t, src)
    return bytes(d) != before


def _drop_entries(d, off, tiles):
    al = anim_desc(d, off)
    if not al:
        return
    o2, n2 = al
    rows = [bytes(d[o2 + 2 + i * 16:o2 + 18 + i * 16]) for i in range(n2)]
    keep = [r for r in rows if struct.unpack_from("<H", r)[0] not in tiles]
    if len(keep) != n2:
        d[o2:o2 + 2 + n2 * 16] = struct.pack("<H", len(keep)) + b"".join(keep)


def _add_entries(d, off, t, src):
    """The 4 animation entries of a pad's picture at t. Each pad needs frames of its own: the game recolours the
    frames, not the tiles, so pads that share them all take one team's colour. The frames the entries had in the
    game's level are used again when they are still there and nobody's; else copies go at the end of the table."""
    al = anim_desc(d, off)
    if not al:
        return
    anim = off + ANIM
    used = {struct.unpack_from("<I", r, 12)[0] for r in _entries(d, off).values()}
    for q, row, frames in zip(QUAD, src["anim"], src["frames"]):
        o2, n2 = anim_desc(d, off)
        n1 = struct.unpack_from("<h", d, anim)[0]
        start = struct.unpack_from("<I", row, 12)[0]
        if start in used or start + len(frames) // 12 > n1 or bytes(d[anim + 2 + start * 12:][:len(frames)]) != frames:
            start = n1
            d[o2:o2] = frames
            o2 += len(frames)
            struct.pack_into("<h", d, anim, n1 + len(frames) // 12)
        used.add(start)
        row = struct.pack("<H", t + q) + row[2:12] + struct.pack("<I", start)
        end = o2 + 2 + n2 * 16
        d[end:end] = row
        struct.pack_into("<H", d, o2, n2 + 1)


def _one(folder, ext):
    return next(iter(glob.glob(os.path.join(folder, "*" + ext))), None)


def source(bind, folder, entry):
    """(PadArt, the pads left bare on purpose) for the level in folder, an edit of entry: the game's level its files
    come from is the one it was made from (tbmap.json's made_from: a story level in another's place), else entry's own.
    A pad the game's own level leaves bare (a team that builds nothing there) stays so while it is not moved; in a
    custom map made from a story level every pad is a player's."""
    made = None
    try:
        with open(os.path.join(folder, "tbmap.json"), encoding="utf-8") as f:
            made = json.load(f).get("made_from")
    except (OSError, ValueError, AttributeError):
        pass
    src = os.path.join(bind, f"{512 + made:04d}" if isinstance(made, int) else entry)
    pnd, pld = _one(src, ".PND"), _one(src, ".PLD")
    if not (pnd and pld):
        return None, set()
    with open(pnd, "rb") as a, open(pld, "rb") as b:
        art = PadArt(a.read(), b.read())
    return art, set() if src != os.path.join(bind, entry) else art.bare


def settle_folder(bind, folder, entry):
    """settle() on the files of a level's edit; True: its PND was written again"""
    art, bare = source(bind, folder, entry)
    pnd, pld = _one(folder, ".PND"), _one(folder, ".PLD")
    if not (art and pnd and pld):
        return False
    with open(pnd, "rb") as a, open(pld, "rb") as b:
        d, pads = bytearray(a.read()), pad_tiles(b.read())
    if not settle(d, pads, art, bare):
        return False
    with open(pnd, "wb") as f:
        f.write(d)
    return True
