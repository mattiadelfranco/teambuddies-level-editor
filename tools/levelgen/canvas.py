"""A level being drawn: the ground, what stands on it, and the rules that keep every tile joined to its neighbours."""
from collections import Counter

import numpy as np

from .level import CORNERS, Prop, steep
from .pieces import label
from . import size as SZ

ALL = tuple((k, f) for f in (False, True) for k in range(4))    # the 8 ways to turn a square: (quarter turns, mirrored)
HURTS = (4, 7)                          # surfaces: lava, poison
FREE, TAKEN, KEPT, PIECE = 0, 1, 2, 3   # a tile's use: plain ground; an edge; plain ground to stay so (bases); a piece


def turned(a, op):
    """an array of rows and columns mirrored left to right (or not), then turned k quarters clockwise"""
    k, flip = op
    return np.rot90(a[:, ::-1] if flip else a, -k)


ORDER = {op: tuple(int(v) for v in turned(np.array([[0, 1], [2, 3]]), op).ravel()) for op in ALL}   # of the 4 corners
TURNS = tuple(ORDER.values())   # every way a picture can lie on a tile: the texture corner each tile corner shows


def moved(x, z, w, h, op):
    """a place in a w x h box, in the box turned the same way"""
    k, flip = op
    if flip:
        x = w - x
    for _ in range(k):
        x, z, w, h = h - z, x, h, w
    return x, z


def yaw(v, op):
    k, flip = op
    return ((2048 - v if flip else v) + 1024 * k) & 4095


def prop_turned(p, x, z, alt, op):
    """yaw: the high half of an object's first rotation number (docs/FORMATS.md, "Object instances")"""
    return p._replace(x=x, z=z, alt=alt, yaw=yaw(p.yaw >> 16 & 4095, op) << 16 | (p.yaw & 0xffff))


def grow(mask, n=1):
    for _ in range(n):
        m = np.pad(mask, 1)
        mask = np.logical_or.reduce([m[1 + a:m.shape[0] - 1 + a, 1 + b:m.shape[1] - 1 + b]
                                     for a in (-1, 0, 1) for b in (-1, 0, 1)])
    return mask


def shrink(mask, n=1):
    return ~grow(~mask, n)


def tidy(mask):
    """an outline the edge pictures can follow: nothing one corner thin, no two parts touching at a corner"""
    mask = mask.copy()
    for _ in range(40):
        p = np.pad(mask, 1, mode="edge")
        two = p[:-1, :-1] & p[1:, :-1] & p[:-1, 1:] & p[1:, 1:]          # 2 x 2 corners inside
        two = np.pad(two, 1)
        keep = (two[:-1, :-1] | two[1:, :-1] | two[:-1, 1:] | two[1:, 1:])[1:-1, 1:-1]
        new = mask & keep
        a, b, c, d = new[:-1, :-1], new[:-1, 1:], new[1:, :-1], new[1:, 1:]
        for r, c_ in zip(*np.nonzero((a & d & ~b & ~c) | (b & c & ~a & ~d))):
            new[r:r + 2, c_:c_ + 2] = True                                # fill the crossing
        if (new == mask).all():
            return new
        mask = new
    return np.zeros_like(mask)


def shut(height, surface):
    """half-tiles a level is not to need: the slopes, what hurts and its bank. The way to everything goes round them; in the
    game one can walk into the lava (save.py ways)"""
    wall = np.repeat(np.repeat(steep(height), 2, 0), 2, 1)
    burns = np.isin(surface & 15, HURTS)
    if burns.any():
        side = burns.shape[0] // 2
        tiles = burns.reshape(side, 2, side, 2).any((1, 3))
        wall |= np.repeat(np.repeat(grow(tiles), 2, 0), 2, 1)
    return wall


class Canvas:
    """at, height: the material and the height of the 65 x 65 grid corners; look, turn: each tile's picture"""

    def __init__(self, kit, material, height, rng):
        self.kit, self.rng = kit, rng
        self.at = np.full((SZ.N + 1, SZ.N + 1), material, int)
        self.height = np.full((SZ.N + 1, SZ.N + 1), height, int)
        look, turn = kit.fill[material]
        self.look = np.full((SZ.N, SZ.N), look, int)
        self.turn = np.empty((SZ.N, SZ.N, 4), np.int8)
        self.turn[:] = turn
        self.use = np.zeros((SZ.N, SZ.N), np.int8)
        self.surface = np.zeros((2 * SZ.N, 2 * SZ.N), np.uint8)
        self._surfaces(np.ones((SZ.N, SZ.N), bool))
        self.props, self.turrets, self.zones, self.hidden, self.powerups = [], [], [], [], []
        self.jumps, self.tunnels = [], []          # the launch pads' pictures; what throws where (extras.py)
        self.timers, self.items = [], []           # what drops at each of powerups; the toy at each of hidden, or -1
        self.pad = 2                               # how many crates wide the pads are: 2 or 3
        self.pads, self.finale, self.posts, self.homes = [], [], [], []
        self.centre = None                         # the place to stand nearest the middle: where the black crates fall
        self.pens, self.points, self.route = [], [], []     # of Capture and Domination (objectives.py)
        self.placed = []                       # (piece, row, column, turn), for whoever looks at the result
        self.tiles_of = Counter((int(kit.level.look[r, c]), kit.level.turn[r][c]) for r in range(64) for c in range(64))

    def _surfaces(self, tiles):
        for r, c in zip(*np.nonzero(tiles)):
            q = self.kit.surface.get(int(self.look[r, c]), (0, 0, 0, 0))
            for j, (a, b) in enumerate(CORNERS):
                self.surface[r * 2 + a, c * 2 + b] = q[self.turn[r, c, j]]

    # -------------------------------------------------------------- regions --
    def open_for(self, material, height=None):
        """the grid corners a region can be cut into: this material all around, nothing drawn on the tiles there"""
        ok = self.at == material
        if height is not None:
            ok &= self.height == height
        busy = np.pad(self.use != FREE, 1)
        ok &= ~(busy[:-1, :-1] | busy[1:, :-1] | busy[:-1, 1:] | busy[1:, 1:])
        p = np.pad(ok, 1, constant_values=True)
        return ok & np.logical_and.reduce([p[1 + a:SZ.N + 2 + a, 1 + b:SZ.N + 2 + b] for a in (-1, 0, 1) for b in (-1, 0, 1)])

    def region(self, mask, band, inside="high", rise=None, smallest=9):
        """Draws a region with the band's edge around it, as much of mask as fits. Returns the corners it took."""
        outer, inner = (band.low, band.high) if inside == "high" else (band.high, band.low)
        rise = band.rise if rise is None else rise
        ok = self.open_for(outer)
        want = mask & ok
        if not want.any():
            return want
        base = Counter(self.height[want].tolist()).most_common(1)[0][0]
        ok = self.open_for(outer, base)
        got = tidy(mask & ok)
        while (got & ~ok).any():                # filling a crossing may have gone too far
            got = tidy(got & ok & ~grow(got & ~ok))
        lab, n = label(got)
        for i in range(1, n + 1):
            if (lab == i).sum() < smallest:
                got[lab == i] = False
        if not got.any():
            return got
        self.at[got] = inner
        self.height[got] = base + (rise if inside == "high" else -rise)
        self._edge(got, band, inside, inner)
        return got

    def _edge(self, got, band, inside, inner):
        q = np.stack([got[a:a + SZ.N, b:b + SZ.N] for a, b in CORNERS], -1)
        n = q.sum(-1)
        look, turn = self.kit.fill[inner]
        self.look[n == 4], self.turn[n == 4] = look, turn
        for r, c in zip(*np.nonzero((n > 0) & (n < 4))):
            high = q[r, c] if inside == "high" else ~q[r, c]
            picks = []
            for look, corners, uses in band.shapes[int(high.sum())]:
                for t in TURNS:
                    if all(bool(corners[t[j]]) == bool(high[j]) for j in range(4)):
                        picks.append((look, t, self.tiles_of[look, t] + .01))
            w = np.array([p[2] for p in picks])
            look, t, _ = picks[self.rng.choice(len(picks), p=w / w.sum())]
            self.look[r, c], self.turn[r, c] = look, t
            self.use[r, c] = TAKEN
        self._surfaces(n > 0)

    def bumps(self, mask, heights):
        """the top of a hill made uneven: heights added to the corners well inside it"""
        core = shrink(np.pad(mask, 1, mode="edge"))[1:-1, 1:-1]
        for r, c in zip(*np.nonzero(core)):
            self.height[r, c] += int(self.rng.choice(heights))

    # --------------------------------------------------------------- pieces --
    def fits(self, piece, r, c, op, gap=0):
        """can a piece lie with its box's corner at row r, column c: all its tiles on plain ground of its material,
        level, with gap tiles of plain ground around"""
        own = turned(piece.piece.tiles, op)
        h, w = own.shape
        if r < 0 or c < 0 or r + h > SZ.N or c + w > SZ.N:
            return False
        if gap:
            own = grow(np.pad(own, gap), gap)
            r, c = r - gap, c - gap
            h, w = own.shape
            top, left = max(-r, 0), max(-c, 0)
            own = own[top:SZ.N - r, left:SZ.N - c]
            r, c = max(r, 0), max(c, 0)
            h, w = own.shape
        if (self.use[r:r + h, c:c + w][own] != FREE).any():
            return False
        p = np.pad(own, 1)
        corner = p[:-1, :-1] | p[1:, :-1] | p[:-1, 1:] | p[1:, 1:]
        if (self.at[r:r + h + 1, c:c + w + 1][corner] != piece.ground).any():
            return False
        z = self.height[r:r + h + 1, c:c + w + 1][corner]
        return bool((z == z[0]).all())

    def put(self, piece, r, c, op):
        p = piece.piece
        own = turned(p.tiles, op)
        h, w = own.shape
        q = np.pad(own, 1)
        corner = q[:-1, :-1] | q[1:, :-1] | q[:-1, 1:] | q[1:, 1:]
        rr, cc = np.nonzero(corner)
        base = int(self.height[r + rr[0], c + cc[0]])
        rise = turned(p.height, op)
        self.height[r:r + h + 1, c:c + w + 1][corner] = base + rise[corner]
        look = turned(np.array(piece.look), op)
        turns = np.array(piece.turn)
        turns = np.stack([turned(turns[..., ORDER[op][j]], op) for j in range(4)], -1)
        self.look[r:r + h, c:c + w][own] = look[own]
        self.turn[r:r + h, c:c + w][own] = turns[own]
        self.use[r:r + h, c:c + w][own] = PIECE
        mask = np.zeros((SZ.N, SZ.N), bool)
        mask[r:r + h, c:c + w] = own
        self._surfaces(mask)
        if not piece.flat:
            full = np.pad(mask, 1)
            deep = full[:-1, :-1] & full[1:, :-1] & full[:-1, 1:] & full[1:, 1:]   # corners with the piece all around
            self.at[deep] = -1
        ph, pw = p.tiles.shape

        def there(x, z):
            x, z = moved(x, z, pw, ph, op)
            return c + x, r + z
        for t in p.props:
            self.props.append(prop_turned(t, *there(t.x, t.z), base + t.alt, op))
        for t in p.turrets:
            x, z = there(t.x, t.z)
            self.turrets.append(t._replace(x=x, z=z, alt=base + t.alt, yaw=yaw(t.yaw, op)))
        for zone in p.zones:
            cells = [there(b / 2 + .25, a / 2 + .25) for a, b in zone]
            self.zones.append([(int(z * 2), int(x * 2)) for x, z in cells])
        for x0, z0, x1, z1, effect in p.jumps:
            (a, b_), (e, d) = there(x0, z0), there(x1, z1)
            self.jumps.append((min(a, e), min(b_, d), max(a, e), max(b_, d), effect))
        self.placed.append((piece, r, c, op))

    # ---------------------------------------------------------------- props --
    def ground_at(self, x, z):
        r, c = min(int(z), SZ.N - 1), min(int(x), SZ.N - 1)
        fz, fx = z - r, x - c
        h = self.height[r:r + 2, c:c + 2]
        return int(round((h[0, 0] * (1 - fx) + h[0, 1] * fx) * (1 - fz) + (h[1, 0] * (1 - fx) + h[1, 1] * fx) * fz))

    def prop(self, model, x, z, profile, angle, low=0, r2=0):
        self.props.append(Prop(model, x, z, self.ground_at(x, z), profile, (angle & 4095) << 16 | low, r2))

    def blocked(self):
        return shut(self.height, self.surface)[::2, ::2]
