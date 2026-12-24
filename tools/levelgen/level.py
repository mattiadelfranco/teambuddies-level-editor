"""One level's files as arrays: what the other modules read and write (the formats: docs/FORMATS.md).

Places are in tiles, x to the east and z to the south, 0 to 64, the tile grid's own frame. Vertices are 65 x 65, tiles
64 x 64, half-tiles 128 x 128; rows are z.
"""
import glob
import os
import struct
from collections import namedtuple

import numpy as np

Prop = namedtuple("Prop", "model x z alt profile yaw r2")   # model: name; yaw, r2: the two rotation numbers
Hidden = namedtuple("Hidden", "x z which")                  # a weapon crate
Turret = namedtuple("Turret", "x z alt kind yaw raw")
Tunnel = namedtuple("Tunnel", "dest flags x0 z0 x1 z1")      # half-tiles, inclusive

ANIM = 64 * 64 * 32          # the animation tables, from the tiles' start (the surface map lies between)
SURFACE = 64 * 64 * 28       # the surface map, from the tiles' start: 128 x 128, z upside down
CORNERS = ((0, 0), (0, 1), (1, 0), (1, 1))   # a tile's NW, NE, SW, SE vertex as (row, column)
BLOCKED = 0x10               # .PTH: units cannot stand here


def one(folder, ext):
    """the level's own file with this extension (not TIM.BND / MDL.BND)"""
    hit = [p for p in glob.glob(os.path.join(folder, "*" + ext)) if os.path.basename(p) not in ("TIM.BND", "MDL.BND")]
    if len(hit) != 1:
        raise ValueError(f"{folder}: {len(hit)} files *{ext}")
    return hit[0]


def read(path):
    with open(path, "rb") as f:
        return f.read()


def tim(d):
    """a 4 bpp TIM: (CLUTs [n, 16, 3] uint8, pixels [h, w] of colour numbers)"""
    clen, _, _, cw, ch = struct.unpack_from("<IHHHH", d, 8)
    c = np.frombuffer(d, "<u2", cw * ch, 20).reshape(ch, cw)
    cluts = np.stack([(c & 31) << 3, (c >> 5 & 31) << 3, (c >> 10 & 31) << 3], -1).astype(np.uint8)
    o = 8 + clen
    iw, ih = struct.unpack_from("<2H", d, o + 8)
    raw = np.frombuffer(d, np.uint8, iw * 2 * ih, o + 12).reshape(ih, iw * 2)
    px = np.empty((ih, iw * 4), np.uint8)
    px[:, 0::2], px[:, 1::2] = raw & 15, raw >> 4
    return cluts, px


def corner_uv(rec):
    """which corner of its texture cell each corner of a tile shows: 4 numbers for NW, NE, SW, SE, bit 0 = right,
    bit 1 = bottom. rec: a tile's (or an animation frame's) bytes: u16 u, u8 v, 4 x s8 (docs/FORMATS.md, Tiles)"""
    u, v, a, b, c, d = struct.unpack_from("<HB4b", rec)
    u, v = u & 63, v & 63
    return tuple((x > 31) + 2 * (y > 31) for x, y in ((u + c, v + d), (u + a + c, v + b + d), (u, v), (u + a, v + b)))


def uv_bytes(cell_u, cell_v, corners):
    """the 7 bytes corner_uv() reads, for the texture cell whose corner is at (cell_u, cell_v)"""
    xy = [((c & 1) * 63, (c >> 1) * 63) for c in corners]
    nw, _, sw, se = xy
    return struct.pack("<HB4b", cell_u + sw[0], cell_v + sw[1], se[0] - sw[0], se[1] - sw[1], nw[0] - sw[0], nw[1] - sw[1])


def sections(pld):
    o = list(struct.unpack_from("<17I", pld, 8)) + [len(pld) - 8]
    return [pld[o[i] + 8:o[i + 1] + 8] for i in range(17)]


def _points(sec, size, fmt):
    n = struct.unpack_from("<I", sec)[0] if len(sec) >= 4 else 0
    return [struct.unpack_from(fmt, sec, 4 + k * size) for k in range(n) if 4 + (k + 1) * size <= len(sec)]


def _t(v):
    return 32 + v / 512


class Level:
    """a level read from its folder"""

    def __init__(self, folder):
        self.folder = folder
        path = one(folder, ".PND")
        self.name = os.path.basename(path)[:-4]
        d = self.pnd = read(path)
        n_models, n_props = struct.unpack_from("<2H", d, 4)
        self.models = [d[12 + i * 32:44 + i * 32].split(b"\0")[0].decode("ascii", "replace") for i in range(n_models)]
        o = 12 + n_models * 32
        self.props = []
        for i in range(n_props):
            m, x, h, z, e, r1, r2 = struct.unpack_from("<I4h2i", d, o + i * 20)
            self.props.append(Prop(self.models[m], x / 8, 64 - z / 8, h, e, r1, r2))
        o += n_props * 20
        n, = struct.unpack_from("<H", d, o)
        self.turrets = []
        for i in range(n):
            r = struct.unpack_from("<10H", d, o + 2 + i * 20)
            self.turrets.append(Turret(r[2] / 8, 64 - r[4] / 8, r[3] - (r[3] >> 15 << 16), r[5], r[7], r))
        o += 2 + n * 20
        self.height = np.frombuffer(d, "<i2", 65 * 65, o).reshape(65, 65).astype(np.int32)
        self.tiles_at = o = o + 65 * 65 * 2
        self.tiles = np.frombuffer(d, np.uint8, 4096 * 28, o).reshape(64, 64, 28)
        self.surface = np.frombuffer(d, np.uint8, 128 * 128, o + SURFACE).reshape(128, 128)[::-1]
        o += ANIM
        n, = struct.unpack_from("<h", d, o)
        self.frames = [d[o + 2 + k * 12:o + 14 + k * 12] for k in range(max(n, 0))]
        o += 2 + max(n, 0) * 12
        n, = struct.unpack_from("<H", d, o)
        self.anims = {}                                # (row, column) -> the entry's bytes after the tile number
        for k in range(n):
            r = d[o + 2 + k * 16:o + 18 + k * 16]
            t, = struct.unpack_from("<H", r)
            self.anims.setdefault((t >> 6, t & 63), r[2:])
        self.tail = d[o + 2 + n * 16:]
        p = self.pld = read(one(folder, ".PLD"))
        s = self.sec = sections(p)
        self.pads = [(_t(a) + .5, _t(b) + .5) for a, b in _points(s[0], 8, "<2h")]   # the middle of the picture
        self.finale = [(_t(a), _t(b)) for a, _, b, _ in _points(s[1], 8, "<4h")]
        self.hidden = [(_t(a), _t(b), w) for a, _, b, w in _points(s[2], 8, "<4h")]
        self.zones = []                                # per crate zone its half-tiles (row, column)
        o = 4
        for _ in range(struct.unpack_from("<I", s[3])[0] if len(s[3]) >= 4 else 0):
            n, = struct.unpack_from("<I", s[3], o)
            self.zones.append([(v >> 7, v & 127) for v in struct.unpack_from(f"<{n}H", s[3], o + 4)])
            o += 4 + n * 2 + (n & 1) * 2
        self.tunnels = [Tunnel(*t) for t in _points(s[10], 12, "<2H4h")]
        self.powerups = [(_t(a), _t(b)) for a, b in _points(s[12], 4, "<2h")]
        self.posts = [(_t(a), _t(b)) for a, _, b, _ in _points(s[14], 8, "<4h")]
        self.homes = [(_t(a), _t(b)) for a, _, b, _ in _points(s[15], 8, "<4h")]
        self.walk = np.frombuffer(read(one(folder, ".PTH")), np.uint8)[:128 * 128].reshape(128, 128)
        self.cluts, self.px = tim(read(one(folder, ".TIM")))
        t = self.tiles.astype(np.int32)
        u, v = t[..., 0] | t[..., 1] << 8, t[..., 2]
        self.look = (v >> 6) << 16 | (u >> 6) << 8 | t[..., 7]   # texture cell and colours of each tile: its look
        self.turn = [[corner_uv(self.tiles[r, c].tobytes()) for c in range(64)] for r in range(64)]

    def texture(self, look):
        """a look's 64 x 64 picture"""
        y, x = (look >> 16) * 64, (look >> 8 & 255) * 64
        px = self.px[y:y + 64, x:x + 64]
        if px.shape != (64, 64) or (look & 255) >= len(self.cluts):
            return np.zeros((64, 64, 3), np.uint8)
        return self.cluts[look & 255][px]


def steep(height):
    """per tile, does the ground rise too much to be walked on (16 = two tiles' worth of height)"""
    c = np.stack([height[:-1, :-1], height[:-1, 1:], height[1:, :-1], height[1:, 1:]])
    return c.max(0) - c.min(0) >= 16


def draw(tiles, cluts, px, height=None, scale=16):
    """the ground from above, lit from the north-west when height is given: [side * scale, side * scale, 3] uint8, side the tiles' own (64 in the game's levels)"""
    from PIL import Image
    side = tiles.shape[0]
    out = np.zeros((side * scale, side * scale, 3), np.uint8)
    seen = {}
    q = (np.arange(scale) + .5) / scale
    for r in range(side):
        for c in range(side):
            k = tiles[r, c, :8].tobytes()
            if k not in seen:
                u, v = struct.unpack_from("<HB", k)
                cell = px[v >> 6 << 6:(v >> 6 << 6) + 64, u >> 6 << 6:(u >> 6 << 6) + 64]
                if cell.shape != (64, 64) or k[7] >= len(cluts):
                    seen[k] = np.zeros((scale, scale, 3), np.uint8)
                else:
                    co = [((a & 1), a >> 1) for a in corner_uv(k)]
                    x = co[0][0] + q[None] * (co[1][0] - co[0][0]) + q[:, None] * (co[2][0] - co[0][0])
                    y = co[0][1] + q[None] * (co[1][1] - co[0][1]) + q[:, None] * (co[2][1] - co[0][1])
                    big = cluts[k[7]][cell]
                    n = 64 // scale
                    if n > 1:                      # each picture dot is the mean of the texture's under it
                        small = big.reshape(scale, n, scale, n, 3).mean((1, 3)).astype(np.uint8)
                        seen[k] = small[np.clip((y * scale).astype(int), 0, scale - 1), np.clip((x * scale).astype(int), 0, scale - 1)]
                    else:
                        seen[k] = big[np.clip((y * 64).astype(int), 0, 63), np.clip((x * 64).astype(int), 0, 63)]
            out[r * scale:(r + 1) * scale, c * scale:(c + 1) * scale] = seen[k]
    if height is not None:
        h = np.asarray(Image.fromarray(height.astype(np.float32)).resize((side * scale, side * scale), Image.BILINEAR))
        gz, gx = np.gradient(h, 1 / scale)
        lit = np.clip(1 - (gx + gz) * .022, .5, 1.5)[..., None]
        out = np.clip(out * lit, 0, 255).astype(np.uint8)
    return out
