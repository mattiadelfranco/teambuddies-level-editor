"""A kit: everything needed to draw a new level with one of the game's levels' textures and models.

Learned from the player's own disc each time (seconds); nothing of the game is kept in this repository.
"""
import hashlib
import os
import struct
from collections import Counter, defaultdict, namedtuple

import numpy as np

from .ground import Ground
from .level import CORNERS, Level, corner_uv
from .pieces import label, pieces

# the game's worlds: their levels (BUDDIES.DAT entries) and the BATTLE SELECT map each lends its battles, units and
# music to (docs/TBMAP_FORMAT.md, "base"): the world's Death Match map
World = namedtuple("World", "name entries base")
WORLDS = (
    World("park", (512, 513, 514, 539, 552, 557), 0),
    World("farm", (518, 515, 516, 517, 553), 6),
    World("desert", (520, 519, 521, 522, 548, 554), 8),
    World("woods", (523, 524, 525, 526, 546, 550), 11),
    World("snow", (529, 527, 528, 530, 551, 555), 17),
    World("jungle", (533, 531, 532, 534, 549), 21),
    World("temple", (537, 535, 536, 538), 25),
    World("space", (543, 540, 541, 542, 556), 31),
)
DEEP = 16            # a rise units cannot walk up
Shape = namedtuple("Shape", "mask rise inside edge level")   # bool [65, 65]; inside: "high" or "low"; edge: touches it


def world_of(entry):
    return next((w for w in WORLDS if entry in w.entries), None)


class Kit:
    """entry: the level whose textures and models are used; data: the disc's levels (dat_estratto/bind)"""
    cache = {}

    @classmethod
    def read(cls, data, entry):
        key = data, entry
        if key not in cls.cache:
            level = Level(os.path.join(data, f"{entry:04d}"))
            ground = Ground(level)
            cls.cache[key] = level, ground, pieces(ground), shapes(ground)
        return cls.cache[key]

    def __init__(self, data, entry):
        self.entry, self.world = entry, world_of(entry)
        self.data = data
        self.level, self.ground = self.read(data, entry)[:2]
        self.bands = self.ground.bands
        self.motion, self.surface = self._motion(self.level), self._surface(self.level)
        self.by_picture = {}
        for k in sorted(self.ground.uses, key=self.ground.uses.get):
            self.by_picture[self._picture(self.level, k)] = k
        self.fill = self._fills()
        self.contrast = {k: float(self.level.texture(k).reshape(-1, 3).std(0).max()) for k in self.ground.uses}
        self.pieces, self.siblings, self.outlines = [], [], []
        for e in self.world.entries:
            level, ground, found, lines = self.read(data, e)
            self.siblings.append(level)
            self.outlines += lines
            same = self._same_looks(level, ground)
            for p in found:
                q = self._own(p, level, ground, same)
                if q:
                    self.pieces.append(q)

    @staticmethod
    def _picture(level, look):
        return hashlib.md5(level.texture(look).tobytes()).digest()

    def _same_looks(self, level, ground):
        """look of another level -> the look here with the same picture"""
        if level is self.level:
            return {k: k for k in ground.uses}
        got = {k: self.by_picture.get(self._picture(level, k)) for k in ground.uses}
        return {k: v for k, v in got.items() if v is not None}

    @staticmethod
    def _motion(level):
        """look -> (kind, ticks, [(look, turn of the picture)]): the tiles that move, all the tiles of a look alike"""
        out = {}
        for (r, c), v in level.anims.items():
            k = int(level.look[r, c])
            if k in out:
                continue
            kind, _, ticks, n, _, start, _ = struct.unpack("<7H", v)
            frames = []
            for f in level.frames[start:start + n]:
                u, vv = struct.unpack_from("<HB", f)
                rel = [0] * 4
                for a, b in zip(level.turn[r][c], corner_uv(f)):
                    rel[a] = b
                frames.append(((vv >> 6) << 16 | (u >> 6) << 8 | f[7], tuple(rel)))
            out[k] = kind, ticks, frames
        return out

    @staticmethod
    def _surface(level):
        """look -> what each quarter of its picture is to walk on (ice, water, mud...), by texture corner"""
        votes = defaultdict(lambda: [Counter() for _ in range(4)])
        for r in range(64):
            for c in range(64):
                for j, (a, b) in enumerate(CORNERS):
                    votes[int(level.look[r, c])][level.turn[r][c][j]][int(level.surface[r * 2 + a, c * 2 + b])] += 1
        return {k: [v.most_common(1)[0][0] for v in q] for k, q in votes.items()}

    def _fills(self):
        """material -> its usual tile: (look, turn)"""
        seen = defaultdict(Counter)
        for r in range(64):
            for c in range(64):
                k = int(self.level.look[r, c])
                if k in self.ground.material:
                    seen[self.ground.material[k]][k, self.level.turn[r][c]] += 1
        return {m: n.most_common(1)[0][0] for m, n in seen.items()}

    def _own(self, p, level, ground, same):
        """a piece of a level of this world in this kit's looks, or None when a picture of it is missing here"""
        r, c = p.at
        h, w = p.tiles.shape
        look = level.look[r:r + h, c:c + w]
        if p.ground not in same or any(int(k) not in same for k in set(look[p.tiles].tolist())):
            return None
        if any(q.model not in self.level.models for q in p.props):
            return None
        m = self.ground.material.get(same[p.ground])
        if m is None:
            return None
        return PieceHere(p, m, [[same.get(int(k), -1) for k in row] for row in look],
                         [level.turn[y][c:c + w] for y in range(r, r + h)])


class PieceHere:
    """a piece and the looks its tiles have in a kit"""

    def __init__(self, p, ground, look, turn):
        self.piece, self.ground, self.look, self.turn = p, ground, look, turn
        self.size = p.tiles.shape
        self.area = int(p.tiles.sum())
        self.flat = not p.height.any()
        r, c = p.at
        self.used = {k for row, own in zip(look, p.tiles) for k, mine in zip(row, own) if mine}
        self.name = f"{p.level.name}@{c},{r}"
        self.house = any(q.model.upper().startswith("BSE") for q in p.props)
        self.top = int(p.height.max())
        self.low = int(p.height.min())


def shapes(ground, smallest=9):
    """the outlines of the level's own regions (a hill, a lake, the rim): [Shape]"""
    lv, out, seen = ground.level, [], set()
    marks = np.stack([ground.at, lv.height], -1).reshape(-1, 2)
    kinds = Counter(map(tuple, marks.tolist()))
    for (m, z), n in kinds.items():
        if m < 0 or n < 40:
            continue
        lab, n = label(~((ground.at == m) & (lv.height == z)), True)
        for i in range(1, n + 1):
            mask = lab == i
            size = int(mask.sum())
            if size < smallest or size > 65 * 65 * .6:
                continue
            edges = Counter()
            for r in range(64):
                for c in range(64):
                    q = mask[r:r + 2, c:c + 2]
                    if q.any() and not q.all():
                        edges[ground.band_of.get(int(lv.look[r, c]), -1)] += 1
            if not edges:
                continue
            b, hits = edges.most_common(1)[0]
            key = mask.tobytes()
            if b < 0 or hits < .6 * sum(edges.values()) or key in seen:
                continue
            seen.add(key)
            band = ground.bands[b]
            inner = Counter(ground.at[mask].tolist())
            high = inner[band.high] >= inner[band.low] if band.low != band.high else lv.height[mask].mean() > z
            touch = bool(mask[0].any() or mask[-1].any() or mask[:, 0].any() or mask[:, -1].any())
            out.append(Shape(mask, band.rise, "high" if high else "low", touch, lv.name))
    return out
