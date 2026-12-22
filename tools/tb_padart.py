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


def ground_under(d, off, t, atlas):
    """What a pad moved or taken away leaves on its 4 tiles (first one t): of the tiles around it, the one that meets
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

    near = {}                                        # the tiles around the 4, the nearest first, with how many there are
    for ring in (1, 2):
        for b in range(max(z - ring, 0), min(z + 2 + ring, 64)):
            for a in range(max(x - ring, 0), min(x + 2 + ring, 64)):
                if max(x - a, a - x - 1, z - b, b - z - 1) == ring:
                    r = rec(a, b)
                    near[r] = near.get(r, 0) + 1
    beside = []                                      # (side of the new tile, side of the ground it meets)
    for k in (0, 1):
        for a, b, mine, its in ((x + k, z - 1, 0, 1), (x + k, z + 2, 1, 0), (x - 1, z + k, 2, 3), (x + 2, z + k, 3, 2)):
            if 0 <= a < 64 and 0 <= b < 64 and sides(rec(a, b)):
                beside.append((mine, sides(rec(a, b))[its]))
    best = None
    for r, n in near.items():
        s = sides(r)
        if s:
            # its own repeat counts more: plain ground rather than a piece of a frame around the pad
            cost = sum(seam(s[m], o) for m, o in beside) + 5 * (seam(s[0], s[1]) + seam(s[2], s[3]))
            if best is None or (cost, -n) < best[0]:
                best = (cost, -n), r
    return best[1] if best else _ground(d, off, t)


def atlas_of(folder):
    """the bytes of a level's ground atlas (.TIM), None: it has none"""
    tim = _one(folder, ".TIM")
    if not tim:
        return None
    with open(tim, "rb") as f:
        return f.read()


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


def place(folder):
    """The pads of a custom map that stand between tiles go to the nearest place where a pad fits: level, dry ground
    with nothing on it, 4 tiles or more from the other pads, that can be walked to from where the pad was (a small
    platform: with less room around the pad), else anywhere. True: the PLD was written again."""
    pnd, pld, pth = (_one(folder, e) for e in (".PND", ".PLD", ".PTH"))
    if not (pnd and pld and pth):
        return False
    with open(pld, "rb") as a, open(pnd, "rb") as b, open(pth, "rb") as c:
        p, d, walk = bytearray(a.read()), b.read(), c.read()[:128 * 128]
    pads = pad_tiles(p)
    if None not in pads:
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
    (lend())."""
    made = made_from(folder)
    src = os.path.join(bind, f"{512 + made:04d}" if isinstance(made, int) else entry)
    pnd, pld = _one(src, ".PND"), _one(src, ".PLD")
    if not (pnd and pld):
        return None, set()
    with open(pnd, "rb") as a, open(pld, "rb") as b:
        art = PadArt(a.read(), b.read())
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
        d, pads = bytearray(a.read()), pad_tiles(b.read())
    if not settle(d, pads, art, bare):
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
        d, pads = a.read(), pad_tiles(b.read())
    return [i + 1 for i, t in enumerate(pads) if t is None or not art.painted(d, t, tiles_offset(d))]
