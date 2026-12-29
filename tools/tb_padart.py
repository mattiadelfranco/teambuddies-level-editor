"""tb_padart.py - a stacking pad and its picture are one thing.

A pad is two pieces of data in the level: its record (PLD block 0: where a team stacks its crates) and the picture
painted on the ground under it, the 2x2 tiles of the coloured square with its arrows (PND tiles) with the animation
entries the game recolours with the team's colour. The game keeps no link between them: a record without the picture
is a pad nobody can see, a picture without the record is a pad where nothing works. settle() puts them together again:
every pad gets its picture where it is missing, and a picture with no pad is painted over with the ground around it.

What a pad looks like is read from the game's own level the map was made from (source()), so the tiles are the ones of
its atlas. Two of the story's levels paint no pads and have no tiles for them (Ewe Fiend, Bossa Nova; their pads stand
between tiles, some in the water or on each other): a custom map made from one gets the picture from another of the
disc's levels put into free cells of its atlas (lend()), and its pads a place where one fits (place()).

A custom map can have pads of 3 x 3 crates (the PC port's manifest: "pad_size": 3) for every team. Their picture is
3 x 3 tiles, made from the level's own (PadArt.sized()); what size a level's pads are is told by where their records
stand on the tile grid (pad_size()), so record and picture can't disagree about it.
"""
import contextlib
import copy
import glob
import json
import os
import struct
from collections import Counter

import tb_drawn
import tb_pictures

REC = 28                      # bytes of a tile's record
QUAD = (0, 1, 64, 65)         # the 2x2 tiles of a pad's picture, from its first one
NINE = tuple(z * 64 + x for z in range(3) for x in range(3))   # and those of a pad of 3 x 3 crates
CORNER = {2: 256, 3: 384}     # a pad's record on its first tile, by its size: the corner of the crates' square
ANIM = 131072                 # the animation tables start here after the tiles (the engine keeps 32 B a tile)
SIDE = 64                     # tiles a side of the PND being changed: another only for the PC port's bigger maps


def _anim(off_tiles):
    return off_tiles + ANIM * SIDE * SIDE // 4096


def anim_desc(d, off_tiles):
    """(offset of the animation entries' count, count), or None when the tables can't be read"""
    anim = _anim(off_tiles)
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
    return off_extra + 2 + struct.unpack_from("<H", d, off_extra)[0] * 20 + (SIDE + 1) * (SIDE + 1) * 2


def span(size, side=None):
    """the tiles of a pad's picture, from its first one; side: of the map, if it is not the one that is worked on"""
    side = side or SIDE
    if side != 64:
        return tuple(z * side + x for z in range(size) for x in range(size))
    return NINE if size == 3 else QUAD


def _records(pld):
    o = struct.unpack_from("<I", pld, 8)[0] + 8
    n = min(struct.unpack_from("<I", pld, o)[0], 16)
    return [struct.unpack_from("<2h", pld, o + 4 + i * 8) for i in range(n)]


def pad_size(pld):
    """how many crates wide a PLD's pads are: 3 when they stand as those of 3 x 3 do, else 2"""
    recs = _records(pld)
    return 3 if recs and all(v % 512 == CORNER[3] for r in recs for v in r) else 2


def pad_tiles(pld):
    """per pad of a PLD (block 0), the first tile of its picture (2x2 tiles, 3x3 when pad_size() is 3); None: off the
    tile grid or the map"""
    size = pad_size(pld)
    out = []
    for x, z in _records(pld):
        on_grid = x % 512 == z % 512 == CORNER[size] and all(-256 * SIDE < v < 256 * SIDE - 512 * (size - 1) for v in (x, z))
        out.append((z + 256 * SIDE) // 512 * SIDE + (x + 256 * SIDE) // 512 if on_grid else None)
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
        self.size = pad_size(pld)      # crates across; its picture's tiles from the first one
        self.span = span(self.size)
        pads = pad_tiles(pld)
        recs = {i: [bytes(pnd[off + (t + q) * REC:off + (t + q + 1) * REC]) for q in self.span]
                for i, t in enumerate(pads) if t is not None}
        self.pads = {}        # pad number in that level -> {"recs", "anim", "frames"}
        self.bare = set()     # its pads (first tile) the game itself leaves without a picture
        for i, r in recs.items():
            anim = [ent.get(pads[i] + q) for q in self.span]
            if all(a and a[2] == 1 for a in anim):
                runs = [struct.unpack_from("<I", a, 12)[0] for a in anim]
                size = [struct.unpack_from("<H", a, 8)[0] for a in anim]
                at = _anim(off) + 2
                self.pads[i] = {"recs": r, "anim": anim,
                                "frames": [bytes(pnd[at + s * 12:at + (s + n) * 12]) for s, n in zip(runs, size)]}
        if not self.pads and len(recs) == len(pads) >= 2 and len({tuple(x[:7] for x in r) for r in recs.values()}) == 1:
            self.pads = {i: {"recs": r, "anim": None, "frames": None} for i, r in recs.items()}
        # in the woods that still picture is the grass itself: what looks like it elsewhere is no pad's
        still = {r[0][:7] for r in recs.values()} if self.pads and not next(iter(self.pads.values()))["anim"] else set()
        self.grass = bool(still) and sum(bytes(pnd[o:o + 7]) in still for o in range(off, off + SIDE * SIDE * REC, REC)) > 8 * len(pads)
        self.goal = bool(still) and not self.grass     # on a football pitch: larger, it runs over the goal and its posts
        self.bare = {pads[i] for i in recs if i not in self.pads}
        self.looks = [{p["recs"][k][:7] for p in self.pads.values()} for k in range(len(self.span))]   # texture, not colour
        self.big = None       # the PadArt of its pads of 3 x 3 crates, and for the page its cells (enlarge())
        self.cells = None
        self.room = True
        self.tim = None       # the atlas of the game's level the picture is from; None: the folder's own has it

    def sized(self, size):
        """the picture of pads this many crates wide; its pads are {} when the level has none"""
        if size == 2:
            return self
        if self.big:
            return self.big
        none = copy.copy(self)
        none.size, none.span, none.pads, none.looks = 3, NINE, {}, []
        return none

    def painted(self, tiles, t, off=0):
        """is the picture on the tiles from t (tiles: bytes with the tile records from off)?"""
        return bool(self.pads) and all(bytes(tiles[off + (t + q) * REC:off + (t + q) * REC + 7]) in self.looks[k]
                                       for k, q in enumerate(self.span))

    def for_pad(self, i):
        """the picture for pad i: the same pad's in the game's level (its colour), else the first painted one's"""
        return self.pads.get(i) or next(iter(self.pads.values()))


def _ground(d, off, t):
    """the most common tile around the 4x4 block at whose centre the 2x2 from t is: the local ground"""
    x0, z0 = t % SIDE - 1, t // SIDE - 1
    around = [bytes(d[off + (z * SIDE + x) * REC:off + (z * SIDE + x + 1) * REC])
              for z in range(z0 - 1, z0 + 5) for x in range(x0 - 1, x0 + 5)
              if not (x0 <= x < x0 + 4 and z0 <= z < z0 + 4) and 0 <= x < SIDE and 0 <= z < SIDE]
    return Counter(around).most_common(1)[0][0]


def ground_under(d, off, t, atlas, n=2):
    """What a pad moved or taken away leaves on its n x n tiles (first one t): of the tiles around it, the one that meets
    the ground beside them with the least visible seams (atlas: the level's .TIM; None: the most common one)."""
    x, z = t % 64, t // 64
    if not atlas:
        return _ground(d, off, t)
    rows, stride, px, cols, lines = _tim(atlas)

    def rec(a, b):
        return bytes(d[off + (b * 64 + a) * REC:off + (b * 64 + a + 1) * REC])

    seen = {}

    def sides(r):
        """the tile's 4 sides (north, south, west, east), 16 pixels each as (r, g, b); None: not a cell of the atlas"""
        if r not in seen:
            u, v = struct.unpack_from("<HB", r)
            ue, ve, us, vs = struct.unpack_from("<4b", r, 3)      # to the east and the other corner, as render_ground.py
            cell, seen[r] = (v >> 6) * cols + (u >> 6), None
            if u >> 6 < cols and v >> 6 < lines and r[7] < rows:
                lines_at = _cell(atlas, cell)

                def pixel(i, j):
                    a = (u & 63) + (i * ue + (63 - j) * us) // 63
                    b = (v & 63) + (i * ve + (63 - j) * vs) // 63
                    a, b = min(max(a, 0), 63), min(max(b, 0), 63)
                    c = struct.unpack_from("<H", atlas, 20 + r[7] * 32 + (atlas[lines_at[b] + a // 2] >> a % 2 * 4 & 15) * 2)[0]
                    return c & 31, c >> 5 & 31, c >> 10 & 31
                run = range(2, 64, 4)
                seen[r] = ([pixel(k, 0) for k in run], [pixel(k, 63) for k in run],
                           [pixel(0, k) for k in run], [pixel(63, k) for k in run])
        return seen[r]

    def seam(a, b):
        return sum(abs(m - n) for p, q in zip(a, b) for m, n in zip(p, q))

    near = {}                                        # the tiles around them, the nearest first, with how many there are
    for ring in (1, 2):
        for b in range(max(z - ring, 0), min(z + n + ring, 64)):
            for a in range(max(x - ring, 0), min(x + n + ring, 64)):
                if max(x - a, a - x - n + 1, z - b, b - z - n + 1) == ring:
                    r = rec(a, b)
                    near[r] = near.get(r, 0) + 1
    beside = []                                      # (side of the new tile, side of the ground it meets)
    for k in range(n):
        for a, b, mine, its in ((x + k, z - 1, 0, 1), (x + k, z + n, 1, 0), (x - 1, z + k, 2, 3), (x + n, z + k, 3, 2)):
            if 0 <= a < 64 and 0 <= b < 64 and sides(rec(a, b)):
                beside.append((mine, sides(rec(a, b))[its]))
    best = None
    for r, many in near.items():
        s = sides(r)
        if s:
            # its own repeat counts more: plain ground rather than a piece of a frame around the pad
            cost = sum(seam(s[m], o) for m, o in beside) + 5 * (seam(s[0], s[1]) + seam(s[2], s[3]))
            if best is None or (cost, -many) < best[0]:
                best = (cost, -many), r
    return best[1] if best else _ground(d, off, t)


def atlas_of(folder):
    """the bytes of a level's ground atlas (.TIM), None: it has none"""
    tim = _one(folder, ".TIM")
    if not tim:
        return None
    with open(tim, "rb") as f:
        return f.read()


def settle(d, pads, art, bare_ok=(), was=(), keep=()):
    """Pads and pictures together in a PND (bytearray, changed in place): pads = pad_tiles() of its PLD; bare_ok: pads
    (first tiles) left without a picture on purpose; was: the pads before an edit, whose picture may be there in part
    (painted over by hand, then the pad moved); keep: tiles not to be touched. A level where all is well is left byte for byte. True: changed."""
    if not art.pads:
        return False
    off = tiles_offset(d)
    here = {t for t in pads if t is not None}
    own = {t + q for t in here for q in art.span}
    before = bytes(d)
    # a picture with no pad (left by a copy, or by a pad taken away)
    gone = set()
    for t in range(0 if art.grass else (SIDE + 1 - art.size) * SIDE):
        cells = {t + q for q in art.span}
        if t % SIDE <= SIDE - art.size and not cells & (own | gone) and art.painted(d, t, off):
            fill = _ground(d, off, t)
            cells -= set(keep)
            for c in cells:
                d[off + c * REC:off + (c + 1) * REC] = fill
            gone |= cells
    for t in () if art.grass else was:
        rest = [t + q for k, q in enumerate(art.span) if t is not None and t + q not in own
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
        if painted and (src["anim"] is None or all(ent.get(t + q, b"\0\0\0")[2] == 1 for q in art.span)):
            continue
        if not painted:
            for q, rec in zip(art.span, src["recs"]):
                d[off + (t + q) * REC:off + (t + q + 1) * REC] = rec
        _drop_entries(d, off, {t + q for q in art.span})   # water, or half of the pad's own
        if src["anim"]:
            _add_entries(d, off, t, src)
    return bytes(d) != before


def settle_pads(d, pld, art, bare_ok=(), was=(), side=64):
    """settle() for the pads of a PLD, of whatever size they are: a picture of the other size goes. side: the tiles a
    side of this PND, when it is not the 64 of the level the picture is from"""
    global SIDE
    if side != 64:
        before, SIDE, art = SIDE, side, copy.copy(art)
        art.span, art.big = span(art.size), None
        try:
            return settle_pads(d, pld, art, bare_ok, was)
        finally:
            SIDE = before
    pads, size = pad_tiles(pld), pad_size(pld)
    still = any(p["anim"] is None for p in art.pads.values())     # in the woods it looks like the ground
    other = not still and settle(d, [], art.sized(5 - size), keep={t + q for t in pads if t is not None for q in span(size)})
    here = settle(d, pads, art.sized(size), bare_ok if size == 2 else (), was)
    return other or here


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
    """The animation entries of a pad's picture at t. Each pad needs frames of its own: the game recolours the
    frames, not the tiles, so pads that share them all take one team's colour. The frames the entries had in the
    game's level are used again when they are still there and nobody's; else copies go at the end of the table."""
    al = anim_desc(d, off)
    if not al:
        return
    anim = _anim(off)
    used = {struct.unpack_from("<I", r, 12)[0] for r in _entries(d, off).values()}
    for q, row, frames in zip(span(3 if len(src["anim"]) == 9 else 2), src["anim"], src["frames"]):
        o2, n2 = anim_desc(d, off)
        n1 = struct.unpack_from("<h", d, anim)[0]
        start = struct.unpack_from("<I", row, 12)[0]
        if start in used or start + len(frames) // 12 > n1 or bytes(d[anim + 2 + start * 12:][:len(frames)]) != frames:
            start = _left_over(d, off, n1, frames)       # what this pad left when it was moved
        if start is None:
            start = n1
            d[o2:o2] = frames
            o2 += len(frames)
            struct.pack_into("<h", d, anim, n1 + len(frames) // 12)
        used.add(start)
        row = struct.pack("<H", t + q) + row[2:12] + struct.pack("<I", start)
        end = o2 + 2 + n2 * 16
        d[end:end] = row
        struct.pack_into("<H", d, o2, n2 + 1)


def _left_over(d, off, n1, frames):
    """the start of a run of frames equal to these that no entry uses, or None"""
    taken = set()
    for r in _entries(d, off).values():
        start = struct.unpack_from("<I", r, 12)[0]
        taken.update(range(start, start + struct.unpack_from("<H", r, 8)[0]))
    table, n = bytes(d[_anim(off) + 2:_anim(off) + 2 + n1 * 12]), len(frames) // 12
    return next((s for s in range(n1 - n + 1) if table.startswith(frames, s * 12) and taken.isdisjoint(range(s, s + n))), None)


def _one(folder, ext):
    return next(iter(glob.glob(os.path.join(folder, "*" + ext))), None)


def made_from(folder):
    """the game's level (entry - 512) a custom map in another's place was made from, or None"""
    try:
        with open(os.path.join(folder, "tbmap.json"), encoding="utf-8") as f:
            return json.load(f).get("made_from")
    except (OSError, ValueError, AttributeError):
        return None


LENDER = "0518"               # Quarrelsome Quarry: 4 painted pads, one per colour
LENT = (0, 4)                 # of its picture's 8 frames, the lamps off and on: the two cells the atlases have free


def _tim(d):
    """a level's 4bpp atlas: (CLUT rows, bytes per pixel row, offset of the pixels, columns of cells, rows)"""
    clen, _, _, _, ch = struct.unpack_from("<IHHHH", d, 8)
    iw, ih = struct.unpack_from("<2H", d, 8 + clen + 8)
    return ch, iw * 2, 8 + clen + 12, iw // 16, ih // 64


def _cell(d, c):
    """the offsets of the 64 pixel rows (32 bytes) of an atlas cell"""
    _, row, px, cols, _ = _tim(d)
    return [px + (c // cols * 64 + y) * row + c % cols * 32 for y in range(64)]


def _rows(d, c):
    return [bytes(d[at:at + 32]) for at in _cell(d, c)]


def is_drawn(tim):
    """is it the atlas of a level made without a disc (tb_drawn.py)?"""
    _, _, _, cols, lines = _tim(tim)
    return tb_drawn.is_drawn([_rows(tim, c) for c in range(cols * lines)])


def is_of_home(bind, folder, entry):
    """Has a level's edit the atlas of the game's level it was made from, as this editor has that? One made without a disc has not,
    where there is one, nor the other way round: the same picture is another cell then"""
    here, there = atlas_of(folder), atlas_of(home(bind, folder, entry))
    return not (here and there) or is_drawn(here) == is_drawn(there)


def _own(bind, folder, write):
    """The pads' picture from the level itself, whose atlas is no other level's here (is_of_home())"""
    with open(_one(folder, ".PND"), "rb") as a, open(_one(folder, ".PLD"), "rb") as b:
        d, p = a.read(), b.read()
    with sized(side_of(d)):
        art = PadArt(d, p)
        art.span = span(art.size, 64)
    if art.pads and art.size == 2:
        art.tim = atlas_of(folder)
        return art
    small = lend(bind, folder, write)
    if small and art.pads:
        small.big = art
    return small or art


def lend(bind, folder, write=False):
    """The PadArt of a level whose atlas has no pad picture, from LENDER's: its two cells and its colours looked for in
    the folder's .TIM and, with write, put into free cells of it when they are not there. None: they are not there."""
    src, tim, pnd = os.path.join(bind, LENDER), _one(folder, ".TIM"), _one(folder, ".PND")
    if not (tim and pnd and all(_one(src, e) for e in (".PND", ".PLD", ".TIM"))):
        return None
    data = {}
    for k, path in {"pnd": _one(src, ".PND"), "pld": _one(src, ".PLD"), "tim": _one(src, ".TIM"),
                    "to": tim, "level": pnd}.items():
        with open(path, "rb") as f:
            data[k] = f.read()
    art, st, d = PadArt(data["pnd"], data["pld"]), data["tim"], bytearray(data["to"])
    cols = _tim(st)[3]
    first = next(iter(art.pads.values()))["frames"][0]
    cells = []                                       # LENDER's cells, and what they become in this atlas
    for n in LENT:
        u, v = struct.unpack_from("<HB", first, n * 12)
        cells.append((v >> 6) * cols + (u >> 6))
    pix = [[st[o:o + 32] for o in _cell(st, c)] for c in cells]
    _, _, _, dcols, drows = _tim(d)
    grid = range(dcols * drows)
    at = [next((c for c in grid if [bytes(d[o:o + 32]) for o in _cell(d, c)] == p), None) for p in pix]
    if at[1] is None and at[0] is not None and not write:
        at[1] = at[0]
    if None in at:
        if not write:
            return None
        lv, off = data["level"], tiles_offset(data["level"])
        n1 = max(struct.unpack_from("<h", lv, off + ANIM)[0], 0)
        used = {(lv[o + 2] >> 6) * dcols + (struct.unpack_from("<H", lv, o)[0] >> 6)
                for o in [off + i * REC for i in range(4096)] + [off + ANIM + 2 + i * 12 for i in range(n1)]}
        free = [c for c in grid if c not in used and c not in at]
        free.sort(key=lambda c: any(any(d[o:o + 32]) for o in _cell(d, c)))   # the empty ones first
        for k, c in enumerate(at):
            if c is None:
                if not free and not k:
                    return None                      # the atlas is full (cells imported by hand)
                if not free:
                    at[k] = at[0]                    # room for one cell only: the lamps stay off
                    break
                at[k] = free.pop(0)
                for o, line in zip(_cell(d, at[k]), pix[k]):
                    d[o:o + 32] = line

    def clut(i):
        """this atlas' row for LENDER's colours i (added at the end with write)"""
        row = st[20 + i * 32:52 + i * 32]
        n = _tim(d)[0]
        hit = next((k for k in range(n) if bytes(d[20 + k * 32:52 + k * 32]) == row), None)
        if hit is None and write and n < 250:
            d[20 + n * 32:20 + n * 32] = row
            struct.pack_into("<I", d, 8, struct.unpack_from("<I", d, 8)[0] + 32)
            struct.pack_into("<H", d, 18, n + 1)
            hit = n
        return hit

    def moved(rec, cell, colour):
        u, v = struct.unpack_from("<HB", rec)
        return struct.pack("<HB", cell % dcols * 64 + (u & 63), cell // dcols * 64 + (v & 63)) + rec[3:7] + bytes([colour]) + rec[8:]

    for p in art.pads.values():
        colour = clut(p["recs"][0][7])
        if colour is None:
            return None
        p["recs"] = [moved(r, at[0], colour) for r in p["recs"]]
        n = [len(f) // 12 for f in p["frames"]]
        p["frames"] = [b"".join(moved(f[k * 12:k * 12 + 12], at[m // 4 <= k < m - m // 4], colour) for k in range(m))
                       for f, m in zip(p["frames"], n)]
    art.looks = [{p["recs"][k][:7] for p in art.pads.values()} for k in range(4)]
    if bytes(d) != data["to"]:
        with open(tim, "wb") as f:
            f.write(d)
    return art


# ---- the picture of a pad of 3 x 3 crates: 3 x 3 tiles, with the crates' 9 squares in the middle and arrows around ----
# It is made of what the level's own 2 x 2 picture has: a tile of it is a corner arrow, two side arrows and a crate's
# square, half a tile each. In the larger one the squares stand across the tiles' edges, so it needs three cells of
# its own in the atlas: a corner, a side and the middle, turned for the 9 tiles.
CORNER_CELL, SIDE_CELL, MIDDLE_CELL = range(3)
BIG = [(CORNER_CELL, "same"), (SIDE_CELL, "same"), (CORNER_CELL, "mirror"),
       (SIDE_CELL, "left"), (MIDDLE_CELL, "same"), (SIDE_CELL, "right"),
       (CORNER_CELL, "flip"), (SIDE_CELL, "flip"), (CORNER_CELL, "both")]
TURN = {"same": (0, 63, 63, 0, 0, -63), "mirror": (63, 63, -63, 0, 0, -63), "flip": (0, 0, 63, 0, 0, 63),   # u, v, deltas
        "both": (63, 0, -63, 0, 0, 63), "left": (63, 0, 0, 63, -63, 0), "right": (63, 63, 0, -63, -63, 0)}


def turn_tile(rec, column, row, how):
    """a tile's record with another cell of the atlas, turned"""
    u, v, *way = TURN[how]
    return struct.pack("<HB4b", column * 64 + u, row * 64 + v, *way) + rec[7:]


def big_for_page(art):
    """what the page draws a pad of 3 x 3 crates with, before a save has put its cells into the atlas: the 9 tiles per
    pad, and the cells, by which the tiles' columns go (None: those of the atlas)"""
    if art.cells:
        return {i: [turn_tile(p["recs"][0], c, 0, how) for c, how in BIG] for i, p in art.pads.items()}, \
            [b"".join(c) for c in art.cells]
    return {i: p["recs"] for i, p in art.sized(3).pads.items()}, None


def _pixels(tim, rec):
    """the 64 x 64 colour numbers of a tile, as the game draws it"""
    u, v = struct.unpack_from("<HB", rec)
    ue, ve, us, vs = struct.unpack_from("<4b", rec, 3)
    lines = _cell(tim, (v >> 6) * _tim(tim)[3] + (u >> 6))

    def at(i, j):
        a = min(max((u & 63) + (i * ue + (63 - j) * us) // 63, 0), 63)
        b = min(max((v & 63) + (i * ve + (63 - j) * vs) // 63, 0), 63)
        return tim[lines[b] + a // 2] >> a % 2 * 4 & 15
    return [[at(i, j) for i in range(64)] for j in range(64)]


def _big_cells(first):
    """the three cells made from the first tile (north-west) of a 2 x 2 picture: 64 rows of 32 bytes each"""
    ground = first[0][0]
    whole = [[ground] * 192 for _ in range(192)]

    def half(x, y):                                  # one of its four half tiles
        return [row[x * 32:x * 32 + 32] for row in first[y * 32:y * 32 + 32]]

    def put(part, x, y):
        for j, row in enumerate(part):
            whole[y + j][x:x + 32] = row
    # the arrow above the squares without the squares' edge under it, in the middle of its half tile and the same on
    # both sides: the picture's right half is its left one turned over
    arrow = [row if j < 30 else [ground] * 32 for j, row in enumerate(half(1, 0))]
    across = [i for i in range(32) if any(row[i] != ground for row in arrow)] or [0, 31]
    c = (across[0] + across[-1]) // 2
    arrow = [[row[c - k] if c >= k else ground for k in [*range(15, -1, -1), *range(16)]] for row in arrow]
    put(half(0, 0), 8, 8)
    for k in (48, 80, 112):
        put(arrow, k, 8)
        put([list(row) for row in zip(*arrow)], 8, k)
    for k in (48, 80, 112):
        for m in (48, 80, 112):
            put(half(1, 1), m, k)
    for k in range(48, 144):                         # the squares' edge above and beside them
        whole[47][k], whole[k][47] = first[31][32 + k % 32], first[32 + k % 32][31]
    return [[bytes(row[x + i] | row[x + i + 1] << 4 for i in range(0, 64, 2)) for row in whole[y:y + 64]]
            for x, y in ((0, 0), (64, 0), (64, 64))]


def _cell_of(rec, cols):
    """the atlas cell of a tile's or a frame's record"""
    return (rec[2] >> 6) * cols + (struct.unpack_from("<H", rec)[0] >> 6)


def _small_cells(art, cols):
    """the atlas cells of the 2 x 2 picture, all its frames"""
    return {_cell_of(r[k:k + n], cols) for p in art.pads.values()
            for rows, n in ((p["recs"], REC), (p["frames"] or (), 12)) for r in rows for k in range(0, len(r), n)}


def _free_cells(tim, pnd, art=None, pads=()):
    """the cells of an atlas no tile and no animation of the level uses, the empty ones first. Most atlases have fewer
    than a pad of 3 x 3 crates needs: after them come those of the 2 x 2 picture (art), which such a map doesn't show,
    when only its pads (pads: their first tiles, while they are still there) use them. restore_small() puts them back."""
    _, _, _, cols, rows = _tim(tim)
    with sized(side_of(pnd)):                        # the level's own, whatever map its pads' picture is read from
        off, squares, frames = tiles_offset(pnd), SIDE * SIDE, _anim(tiles_offset(pnd))
    n1 = max(struct.unpack_from("<h", pnd, frames)[0], 0)
    tiles = [_cell_of(pnd[off + i * REC:off + i * REC + 3], cols) for i in range(squares)]
    runs = [bytes(pnd[frames + 2 + i * 12:frames + 14 + i * 12]) for i in range(n1)]
    used = {*tiles, *(_cell_of(r, cols) for r in runs), *(c for c in range(cols * rows) if tb_pictures.is_own(tim, c))}
    free = sorted((c for c in range(cols * rows) if c not in used),
                  key=lambda c: any(any(tim[o:o + 32]) for o in _cell(tim, c)))
    if not art or not art.tim:
        return free
    own = {t + q for t in pads if t is not None for q in QUAD}
    shown = set()                                    # the frames of what isn't a pad
    for t, r in _entries(pnd, off).items():
        if t not in own:
            start = struct.unpack_from("<I", r, 12)[0]
            shown.update(range(start, start + struct.unpack_from("<H", r, 8)[0]))
    others = {c for t, c in enumerate(tiles) if t not in own}
    others |= {_cell_of(r, cols) for i, r in enumerate(runs) if i in shown}
    return free + sorted(_small_cells(art, cols) - others - set(free))


def _wide_cells(art, tim):
    """the three cells of the larger picture with the lamps off and, when the level's pads have lamps, those with them lit"""
    first = next(iter(art.pads.values()))
    lamps = [first["recs"][0]] + ([_lit(first["frames"][0])] if first["frames"] else [])
    if tb_drawn.is_drawing(_rows(tim, _cell_of(lamps[0], _tim(tim)[3]))):
        return tb_drawn.wide_pads()[:len(lamps)]
    return [_big_cells(_pixels(tim, rec)) for rec in lamps]


def restore_small(art, tim):
    """The cells of the 2 x 2 picture that enlarge() used for the larger one get their own again (tim: bytearray).
    True: some did"""
    if not (art.tim and art.cells):
        return False
    big = {b"".join(c) for look in _wide_cells(art, art.tim) for c in look}
    changed = False
    for c in _small_cells(art, _tim(tim)[3]):
        if b"".join(bytes(tim[o:o + 32]) for o in _cell(tim, c)) in big:
            for o, s in zip(_cell(tim, c), _cell(art.tim, c)):
                tim[o:o + 32] = art.tim[s:s + 32]
            changed = True
    return changed


def _lit(frames):
    """of a tile's frames, the one with the lamps lit"""
    return frames[len(frames) // 24 * 12:][:12]


def small_for_page(art, tim, first):
    """what the page draws a 2 x 2 pad with while its cells hold the larger picture: the 4 tiles per pad, on cells
    numbered from first, and those cells; None: the atlas has them"""
    cols = _tim(tim)[3]
    cells = sorted({_cell_of(r, cols) for p in art.pads.values() for r in p["recs"]})
    if not art.tim or all(tim[a:a + 32] == art.tim[b:b + 32] for c in cells for a, b in zip(_cell(tim, c), _cell(art.tim, c))):
        return None
    recs = {i: [struct.pack("<HB", (first + cells.index(_cell_of(r, cols))) * 64 + (r[0] & 63), r[2] & 63) + r[3:]
                for r in p["recs"]] for i, p in art.pads.items()}
    return recs, [b"".join(bytes(art.tim[o:o + 32]) for o in _cell(art.tim, c)) for c in cells]


def enlarge(art, tim, pnd, make=False, pads=()):
    """Gives a level's PadArt the picture of its pads of 3 x 3 crates (art.big) and, for the page, its three cells with
    the lamps off (art.cells) and whether the atlas has room for them (art.room). tim: the level's atlas, a bytearray:
    with make, the cells that are not in it are put into free ones (True: some were); without, art.big stays None until
    they are there. pads: the pads of 2 x 2 crates still on the ground, whose picture's cells may be used too."""
    if not art.pads or art.big:
        return False
    if all(len({r[:7] for r in p["recs"]}) == 1 for p in art.pads.values()):   # the same tile 4 times: here it is 9
        big = copy.copy(art)
        big.size, big.span = 3, NINE
        big.pads = {i: {k: v and [v[0]] * 9 for k, v in p.items()} for i, p in art.pads.items()}
        big.looks = [{p["recs"][0][:7] for p in big.pads.values()}] * 9
        art.big = big
        return False
    looks = _wide_cells(art, art.tim or tim)
    art.cells = looks[0]
    _, _, _, cols, rows = _tim(tim)
    have = {}
    for c in range(cols * rows):
        have.setdefault(b"".join(bytes(tim[o:o + 32]) for o in _cell(tim, c)), c)
    at = [[have.get(b"".join(c)) for c in look] for look in looks]
    changed = False
    free = [c for c in _free_cells(tim, pnd, art, pads) if c not in {n for a in at for n in a}] if None in at[0] + at[-1] else []
    art.room = at[0].count(None) <= len(free)
    if make:
        for a, look in zip(at, looks):
            if a.count(None) <= len(free):           # no room for the lit ones: the lamps stay off
                for k, n in enumerate(a):
                    if n is None:
                        a[k], changed = free.pop(0), True
                        for o, line in zip(_cell(tim, a[k]), look[k]):
                            tim[o:o + 32] = line
    if None in at[0]:
        return changed
    if None in at[-1]:
        at[-1] = at[0]

    def turned(rec, cell, how):
        return turn_tile(rec, cell % cols, cell // cols, how)
    big = copy.copy(art)
    big.size, big.span, big.pads = 3, NINE, {}
    for i, p in art.pads.items():
        runs = p["frames"] and [p["frames"][0][k:k + 12] for k in range(0, len(p["frames"][0]), 12)]
        m = len(runs or ())
        big.pads[i] = {"recs": [turned(p["recs"][0], at[0][c], how) for c, how in BIG],
                       "anim": p["anim"] and [p["anim"][0]] * 9,
                       "frames": runs and [b"".join(turned(f, at[-1 if m // 4 <= k < m - m // 4 else 0][c], how)
                                                    for k, f in enumerate(runs)) for c, how in BIG]}
    big.looks = [{p["recs"][k][:7] for p in big.pads.values()} for k in range(9)]
    art.big = big
    return changed


@contextlib.contextmanager
def sized(side):
    """while a PND of this many tiles a side is worked on"""
    global SIDE
    before, SIDE = SIDE, side
    try:
        yield
    finally:
        SIDE = before


def side_of(pnd):
    """a map's side in tiles: 64, or what the PND of one of the PC port's bigger maps says"""
    n = struct.unpack_from("<H", pnd, 8)[0] - 1 if len(pnd) >= 12 else 64
    return n if n in range(72, 121, 8) else 64


def place(folder):
    """The pads of a custom map that stand between tiles go to the nearest place where a pad fits: level, dry ground
    with nothing on it, 4 tiles or more from the other pads, that can be walked to from where the pad was (a small
    platform: with less room around the pad), else anywhere. True: the PLD was written again."""
    pnd, pld, pth = (_one(folder, e) for e in (".PND", ".PLD", ".PTH"))
    if not (pnd and pld and pth):
        return False
    with open(pld, "rb") as a, open(pnd, "rb") as b, open(pth, "rb") as c:
        p, d, walk = bytearray(a.read()), b.read(), c.read()[:128 * 128]
    if side_of(d) != 64:      # a bigger map of the PC port: its pads are left where they are
        return False
    pads = pad_tiles(p)
    if None not in pads or pad_size(p) == 3:
        return False
    off = tiles_offset(d)
    n_names, n_inst = struct.unpack_from("<2H", d, 4)
    hm = struct.unpack_from("<4225h", d, off - 65 * 65 * 2)
    things = [struct.unpack_from("<h2xh", d, 12 + n_names * 32 + i * 20 + 4) for i in range(n_inst)]
    things = [(x / 8, 64 - z / 8) for x, z in things]
    piece = {}                                       # half-tile -> which piece of ground units can walk on it is in
    for i in range(128 * 128):
        if i in piece or walk[i] & 16:
            continue
        todo, piece[i] = [i], i
        while todo:
            c = todo.pop()
            for n, ok in ((c - 1, c % 128), (c + 1, c % 128 < 127), (c - 128, c >= 128), (c + 128, c < 127 * 128)):
                if ok and n not in piece and not walk[n] & 16:
                    piece[n] = i
                    todo.append(n)
    moving = set(_entries(d, off))                   # water, lava

    def fits(x, z, room):
        """the piece of ground a pad's square from (x, z) with room tiles around it would be on; None: it does not fit"""
        span = range(-room, 2 + room)
        block = [(x + i, z + j) for j in span for i in span]
        hs = [hm[(z + j) * 65 + x + i] for j in range(-room, 3 + room) for i in range(-room, 3 + room)]
        on = {piece.get((b * 2 + j) * 128 + a * 2 + i) for a, b in block for i in (0, 1) for j in (0, 1)}
        if (max(hs) - min(hs) > 1 or len(on) != 1 or any(b * 64 + a in moving for a, b in block)
                or any(max(abs(a - x - 1), abs(b - z - 1)) < 1.5 + room for a, b in things)):
            return None
        return on.pop()

    spots = {room: {(x, z): n for z in range(1, 61) for x in range(1, 61) if (n := fits(x, z, room)) is not None}
             for room in (1, 0)}
    o = struct.unpack_from("<I", p, 8)[0] + 12
    done = [(t % 64, t // 64) for t in pads if t is not None]
    for i, t in enumerate(pads):
        if t is not None:
            continue
        x, z = (v / 512 + 31 for v in struct.unpack_from("<2h", p, o + i * 8))
        home = piece.get(int(z * 2 + 2) * 128 + int(x * 2 + 2))
        s = None
        for room, here in ((1, True), (0, True), (1, False), (0, False)):
            near = [c for c, n in spots[room].items() if (n == home or not here)
                    and all(max(abs(c[0] - a), abs(c[1] - b)) >= 4 for a, b in done)]
            if near:
                s = min(near, key=lambda c: (c[0] - x) ** 2 + (c[1] - z) ** 2)
                break
        if s is None:                                # no such place: on the tile grid at least
            s = tuple(max(1, min(60, round(v))) for v in (x, z))
        done.append(s)
        struct.pack_into("<2h", p, o + i * 8, s[0] * 512 - 16128, s[1] * 512 - 16128)
    with open(pld, "wb") as f:
        f.write(p)
    return True


def source(bind, folder, entry, write=False):
    """(PadArt, the pads left bare on purpose) for the level in folder, an edit of entry: the game's level its files
    come from is the one it was made from (tbmap.json's made_from: a story level in another's place), else entry's own.
    A pad the game's own level leaves bare (a team that builds nothing there) stays so while it is not moved; in a
    custom map made from a story level every pad is a player's. write: the folder's atlas may be given the picture
    (lend(), and enlarge() when the level's pads are of 3 x 3 crates)."""
    art, bare = _source(bind, folder, entry, write)
    here, places = (_one(folder, e) for e in (".PND", ".PLD"))
    if art and here and places:
        with open(here, "rb") as a, open(places, "rb") as b:
            enlarge_in(folder, art, a.read(), b.read(), write)
    return art, bare


def enlarge_in(folder, art, pnd, pld, write, to=None):
    """enlarge() with the atlas of a level's folder. write: the atlas gets the cells of the pads the level has (pld), or
    is to have (to: 2 or 3 crates wide), when they are not in it"""
    tim = _one(folder, ".TIM")
    if not (tim and art and art.pads):
        return
    with open(tim, "rb") as f:
        atlas = bytearray(f.read())
    size = pad_size(pld)
    changed = enlarge(art, atlas, pnd, write and (to or size) == 3, pad_tiles(pld) if size == 2 else ())
    if write and (to or size) == 2:
        changed = restore_small(art, atlas)
    if changed:
        with open(tim, "wb") as f:
            f.write(atlas)


def home(bind, folder, entry):
    """the folder of the game's level that the files in folder, an edit of entry, come from"""
    made = made_from(folder)
    return os.path.join(bind, f"{512 + made:04d}" if isinstance(made, int) else entry)


def _source(bind, folder, entry, write):
    src = home(bind, folder, entry)
    if folder != src and _one(folder, ".PND") and _one(folder, ".PLD") and not is_of_home(bind, folder, entry):
        return _own(bind, folder, write), set()
    pnd, pld = _one(src, ".PND"), _one(src, ".PLD")
    if not (pnd and pld):
        return None, set()
    with open(pnd, "rb") as a, open(pld, "rb") as b:
        art = PadArt(a.read(), b.read())
    if art.pads:
        art.tim = atlas_of(src)
    if src == os.path.join(bind, entry):
        return art, art.bare
    return (art if art.pads else lend(bind, folder, write) or art), set()


def settle_folder(bind, folder, entry):
    """settle() on the files of a level's edit; True: they were changed"""
    art, bare = source(bind, folder, entry, write=True)
    placed = isinstance(made_from(folder), int) and place(folder)
    pnd, pld = _one(folder, ".PND"), _one(folder, ".PLD")
    if not (art and pnd and pld):
        return False
    with open(pnd, "rb") as a, open(pld, "rb") as b:
        d, p = bytearray(a.read()), b.read()
    if not settle_pads(d, p, art, bare, side=side_of(d)):
        return placed
    with open(pnd, "wb") as f:
        f.write(d)
    return True


def without_picture(bind, folder, entry):
    """the numbers (from 1) of a custom map's pads nobody will see in the game: the atlas had no room for the picture"""
    art, bare = source(bind, folder, entry)
    pnd, pld = _one(folder, ".PND"), _one(folder, ".PLD")
    if not (art and pnd and pld) or not isinstance(made_from(folder), int):
        return []
    with open(pnd, "rb") as a, open(pld, "rb") as b:
        d, p = a.read(), b.read()
    art, pads = art.sized(pad_size(p)), pad_tiles(p)
    return [i + 1 for i, t in enumerate(pads) if t is None or not art.painted(d, t, tiles_offset(d))]
