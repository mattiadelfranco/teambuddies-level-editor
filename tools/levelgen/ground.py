"""What the ground of a level is made of, learned from the level itself.

The game's levels are drawn like contour maps: every corner of the tile grid belongs to a material (grass, sand, the
top of a hill...), a tile whose four corners agree shows that material, and a tile between two materials shows one of
three pictures, turned as needed: a straight edge, an outer corner, an inner corner. Those three pictures are a Band.
Nothing in the files says which picture is what, so it is worked out here from how they are used.
"""
from collections import Counter, defaultdict, namedtuple

import numpy as np

from .level import CORNERS

# low, high: the material on either side; rise: how much higher the high side is; low_h: the low side's usual height;
# shapes: {1, 2, 3 corners on the high side: [(look, which texture corners are high, uses)]}
Band = namedtuple("Band", "low high rise low_h shapes uses")

SIDES = ((0, 1, (1, 3), (0, 2)), (1, 0, (2, 3), (0, 1)))   # neighbour's row, column; corners shared, mine and its


def _pairs(a):
    """the grid's neighbouring tiles, both ways, as two flat arrays"""
    return (np.concatenate([a[:, :-1].ravel(), a[:-1].ravel()]), np.concatenate([a[:, 1:].ravel(), a[1:].ravel()]))


class Ground:
    """material[look], corners[(look, texture corner)] -> material, at[65, 65] -> material (-1 unknown), bands"""

    def __init__(self, level):
        self.level = level
        self.looks = level.look
        self.uses = Counter(self.looks.ravel().tolist())
        tex = {k: level.texture(k).reshape(-1, 3).astype(float) for k in self.uses}
        self.colour = {k: t.mean(0) for k, t in tex.items()}
        self.pad_looks = self._pad_looks()
        self._find_fills({k: t.std(0).max() for k, t in tex.items()})
        self._learn()
        for _ in range(6):                      # a picture that often lies next to itself is a material too
            k = self._missed_fill()
            if k is None:
                break
            self.material[k] = k
            self._learn()
        self._merge_shades()
        self._learn()
        self._learn_edges()

    def _pad_looks(self):
        out = set()
        for x, z in self.level.pads:
            for r in (int(z - .5), int(z + .5)):
                for c in (int(x - .5), int(x + .5)):
                    out.add(int(self.looks[min(r, 63), min(c, 63)]))
        return {k for k in out if self.uses[k] <= 16}

    def _find_fills(self, contrast):
        """materials: the pictures that cover 2 x 2 tiles, and the plain-coloured ones in their other colours"""
        k = self.looks
        same = (k[:-1, :-1] == k[1:, :-1]) & (k[:-1, :-1] == k[:-1, 1:]) & (k[:-1, :-1] == k[1:, 1:])
        fills = [a for a, n in Counter(k[:-1, :-1][same].tolist()).items() if n >= 3 and a not in self.pad_looks]
        plain = {a >> 8 for a in fills if contrast[a] < 12}
        fills += [a for a, n in self.uses.items() if a >> 8 in plain and a not in fills and n >= 4]
        self.material = {a: a for a in fills}

    def _missed_fill(self):
        unknown = Counter()
        for k, n in self.uses.items():
            if k not in self.material and k not in self.pad_looks and sum((k, j) not in self.corners for j in range(4)) >= 2:
                unknown[k] = n
        a, b = _pairs(self.looks)
        twins = Counter(a[a == b].tolist())
        found = [(n, k) for k, n in unknown.items() if twins[k] >= max(3, .25 * n)]
        return max(found)[1] if found else None

    def _merge_shades(self):
        """materials that lie side by side with no edge between them and look alike are one, in several shades"""
        near = Counter()
        for a, b in zip(*(x.tolist() for x in _pairs(self.looks))):
            if a != b and a in self.material and b in self.material:
                near[min(a, b), max(a, b)] += 1
        for (a, b), n in near.most_common():
            if n >= 6 and n > .15 * min(self.uses[a], self.uses[b]) and np.abs(self.colour[a] - self.colour[b]).max() < 40:
                ma, mb = self.material[a], self.material[b]
                keep = ma if self.uses[ma] >= self.uses[mb] else mb
                self.material = {k: keep if m in (ma, mb) else m for k, m in self.material.items()}

    def _learn(self):
        """the material of every grid corner and of every picture's corners, each from the other until they agree"""
        looks, turn, mat = self.looks.tolist(), self.level.turn, self.material
        known = {(k, j): m for k, m in mat.items() for j in range(4)}
        corners = dict(known)
        for _ in range(12):
            votes = [[Counter() for _ in range(65)] for _ in range(65)]
            for r in range(64):
                for c in range(64):
                    k = looks[r][c]
                    for j, (a, b) in enumerate(CORNERS):
                        m = corners.get((k, turn[r][c][j]))
                        if m is not None:
                            votes[r + a][c + b][m] += 3 if k in mat else 1
            at = [[v.most_common(1)[0][0] if v else -1 for v in row] for row in votes]
            seen = defaultdict(Counter)
            for r in range(64):
                for c in range(64):
                    k = looks[r][c]
                    if k not in mat:
                        for j, (a, b) in enumerate(CORNERS):
                            if at[r + a][c + b] >= 0:
                                seen[k, turn[r][c][j]][at[r + a][c + b]] += 1
            new = dict(known)
            for q, n in seen.items():
                m, hits = n.most_common(1)[0]
                if hits * 2 >= sum(n.values()):
                    new[q] = m
            if new == corners:
                break
            corners = new
        self.corners, self.at = corners, np.array(at)
        self.explained = np.array([[all(corners.get((looks[r][c], turn[r][c][j]), -2) == at[r + a][c + b]
                                        for j, (a, b) in enumerate(CORNERS)) for c in range(64)] for r in range(64)])

    def _learn_edges(self):
        height, looks, turn = self.level.height, self.looks.tolist(), self.level.turn
        rel = defaultdict(list)
        for r in range(64):
            for c in range(64):
                h = [0] * 4
                for j, (a, b) in enumerate(CORNERS):
                    h[turn[r][c][j]] = height[r + a, c + b]
                rel[looks[r][c]].append(h)
        self.edges, self.decor = {}, {}         # look -> (low, high, high texture corners, rise, low height); -> material
        for k, hs in rel.items():
            mats = [self.corners.get((k, j)) for j in range(4)]
            if k in self.material or None in mats:
                continue
            h = np.array(hs, float)
            mid = np.median(h - h.min(1, keepdims=True), 0)
            kinds = sorted(set(mats))
            if len(kinds) == 2:
                low, high = kinds
                q = [int(m == high) for m in mats]
            elif len(kinds) == 1:
                low = high = kinds[0]
                if mid.max() < 3:
                    self.decor[k] = low
                    continue
                q = [int(x > mid.max() / 2) for x in mid]
            else:
                continue
            if sum(q) in (0, 4) or q in ([1, 0, 0, 1], [0, 1, 1, 0]):
                continue
            up, down = [j for j in range(4) if q[j]], [j for j in range(4) if not q[j]]
            rise, low_h = float(np.median(h[:, up].mean(1) - h[:, down].mean(1))), float(np.median(h[:, down].mean(1)))
            if rise < 0:
                low, high, q, low_h, rise = high, low, [1 - x for x in q], low_h + rise, -rise
            self.edges[k] = (low, high, tuple(q), rise, low_h)
        self._group_edges(looks, turn)

    def _group_edges(self, looks, turn):
        """bands: the edge pictures that continue one another"""
        joins = Counter()
        for r in range(64):
            for c in range(64):
                a = looks[r][c]
                for dr, dc, mine, its in SIDES:
                    if r + dr > 63 or c + dc > 63 or a not in self.edges:
                        continue
                    b = looks[r + dr][c + dc]
                    if b == a or b not in self.edges or self.edges[a][:2] != self.edges[b][:2]:
                        continue
                    qa = [self.edges[a][2][turn[r][c][j]] for j in mine]
                    qb = [self.edges[b][2][turn[r + dr][c + dc][j]] for j in its]
                    if qa == qb and qa[0] != qa[1]:
                        joins[min(a, b), max(a, b)] += 1
        root = {k: k for k in self.edges}

        def find(k):
            while root[k] != k:
                k = root[k]
            return k
        for (a, b), n in joins.most_common():
            if n >= 3 and n >= .15 * min(self.uses[a], self.uses[b]):
                root[find(a)] = find(b)
        groups = defaultdict(list)
        for k in self.edges:
            groups[find(k)].append(k)
        self.band_of, self.bands = {}, []
        for g in sorted(groups.values(), key=lambda g: -sum(self.uses[k] for k in g)):
            shapes = defaultdict(list)
            for k in g:
                shapes[sum(self.edges[k][2])].append((k, self.edges[k][2], self.uses[k]))
            if len(shapes) < 3:
                continue
            n = sum(self.uses[k] for k in g)
            mean = [sum(self.edges[k][i] * self.uses[k] for k in g) / n for i in (3, 4)]
            for k in g:
                self.band_of[k] = len(self.bands)
            low, high = self.edges[g[0]][:2]
            self.bands.append(Band(low, high, round(mean[0] / 4) * 4, round(mean[1] / 4) * 4, dict(shapes), n))
