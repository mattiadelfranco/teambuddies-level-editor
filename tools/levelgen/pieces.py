"""The things a level is built with: ponds, hills, buildings, flower beds... each cut out of the level it is in.

A piece is a group of tiles with nothing around it but one material, flat at one height, so it can be put down again
wherever that material is, turned any of the four ways, and the ground around it still fits.
"""
from collections import namedtuple

import numpy as np

from .level import CORNERS

# tiles: bool [rows, columns], which of the box's tiles are the piece's; bytes, height (from the ground up), surface: the
# box's. ground: the material around it, base: that ground's height; props...: places from the box's corner; edge: the
# sides of the map it touches; at: the box's row and column in its level; jumps: its launch pads, (x0, z0, x1, z1, effect)
Piece = namedtuple("Piece", "level ground base tiles bytes height surface anims props turrets zones hidden powerups "
                            "edge at jumps")


def label(mask, diagonal=False):
    """the connected groups of a bool grid: (numbers from 1, 0 outside; how many)"""
    out = np.zeros(mask.shape, int)
    n = 0
    steps = [(0, 1), (1, 0), (0, -1), (-1, 0)] + ([(1, 1), (1, -1), (-1, 1), (-1, -1)] if diagonal else [])
    for r, c in zip(*np.nonzero(mask)):
        if out[r, c]:
            continue
        n += 1
        out[r, c] = n
        todo = [(r, c)]
        while todo:
            y, x = todo.pop()
            for dy, dx in steps:
                a, b = y + dy, x + dx
                if 0 <= a < mask.shape[0] and 0 <= b < mask.shape[1] and mask[a, b] and not out[a, b]:
                    out[a, b] = n
                    todo.append((a, b))
    return out, n


def grounds(ground, smallest=40):
    """what things can stand on: [(material, height, plain, open)], the widest first. open, bool [64, 64]: the tiles
    that are this material and flat at this height; plain: those of them with no picture on, such as flowers"""
    lv = ground.level
    h = np.stack([lv.height[a:a + 64, b:b + 64] for a, b in CORNERS])
    m = np.stack([ground.at[a:a + 64, b:b + 64] for a, b in CORNERS])
    even = (h == h[0]).all(0) & (m == m[0]).all(0) & ground.explained
    plain = np.vectorize(ground.material.__contains__)(ground.looks)
    out = []
    for mat in sorted(set(m[0][even].tolist()) - {-1}):
        for z in sorted(set(h[0][even & (m[0] == mat)].tolist())):
            here = even & (m[0] == mat) & (h[0] == z)
            if here.sum() >= smallest:
                out.append((mat, z, here & plain, here))
    return sorted(out, key=lambda t: -t[3].sum())


def pieces(ground, largest=26):
    """every piece of the level that fits largest x largest tiles"""
    lv = ground.level
    pads = np.zeros((64, 64), bool)
    for x, z in lv.pads:
        pads[max(int(z - .5), 0):int(z + 1.5), max(int(x - .5), 0):int(x + 1.5)] = True
    keep = pads.copy()                              # tiles that stay where they are
    for t in lv.tunnels:
        if t.flags & 15 and t.x1 - t.x0 < 4 and t.z1 - t.z0 < 4:
            continue                                # a launch pad stands by itself: a piece like the others
        keep[t.z0 // 2:t.z1 // 2 + 1, t.x0 // 2:t.x1 // 2 + 1] = True
    out, seen = [], set()
    for m, z, plain, flat in grounds(ground):
        there = (ground.at == m) & (lv.height == z)  # the corners that are the ground: pieces end at them
        other, n1 = label(~there, True)
        touch = np.stack([other[a:a + 64, b:b + 64] for a, b in CORNERS]).max(0)
        for own, n in ((touch, n1), label(flat & ~plain & ~pads, True)):
            for i in range(1, n + 1):
                tiles = own == i
                rows, cols = np.nonzero(tiles.any(1))[0], np.nonzero(tiles.any(0))[0]
                box = (int(rows[0]), int(rows[-1]) + 1, int(cols[0]), int(cols[-1]) + 1)
                if max(box[1] - box[0], box[3] - box[2]) > largest or box in seen or (tiles & keep).any():
                    continue
                seen.add(box)
                out.append(_cut(lv, m, z, tiles, box))
    done = {(p.at[1] + round(j[0]), p.at[0] + round(j[1])) for p in out for j in p.jumps if j[4]}
    return out + [p for t in lv.tunnels if t.flags & 15 and t.flags >> 8 and (round(t.x0 / 2), round(t.z0 / 2)) not in done
                  for p in _around(ground, t)]


def _around(ground, t):
    """a launch pad joined to other things: the smallest square around it that ends on plain ground"""
    lv = ground.level
    x, z = (t.x0 + t.x1 + 1) / 4, (t.z0 + t.z1 + 1) / 4
    for n in range(3, 10):
        for r, c in {(int(z - n / 2 + d), int(x - n / 2 + e)) for d in (0, .5) for e in (0, .5)}:
            if r < 0 or c < 0 or max(r, c) + n > 64:
                continue
            m, h = ground.at[r:r + n + 1, c:c + n + 1], lv.height[r:r + n + 1, c:c + n + 1]
            rim = np.ones((n + 1, n + 1), bool)
            rim[1:-1, 1:-1] = False
            if m[0, 0] < 0 or (m[rim] != m[0, 0]).any() or (h[rim] != h[0, 0]).any():
                continue
            own = np.zeros((64, 64), bool)
            own[r:r + n, c:c + n] = True
            return [_cut(lv, int(m[0, 0]), int(h[0, 0]), own, (r, r + n, c, c + n))]
    return []


def _cut(lv, m, z, own, box):
    r0, r1, c0, c1 = box

    def inside(x, zz):
        return 0 <= x < 64 and 0 <= zz < 64 and own[int(zz), int(x)]

    def moved(things):
        return [p._replace(x=p.x - c0, z=p.z - r0, alt=p.alt - z) for p in things if inside(p.x, p.z)]
    return Piece(
        lv, m, z, own[r0:r1, c0:c1], lv.tiles[r0:r1, c0:c1], lv.height[r0:r1 + 1, c0:c1 + 1] - z,
        lv.surface[r0 * 2:r1 * 2, c0 * 2:c1 * 2],
        {(a - r0, b - c0): v for (a, b), v in lv.anims.items() if own[a, b]}, moved(lv.props), moved(lv.turrets),
        [[(a - r0 * 2, b - c0 * 2) for a, b in zone] for zone in lv.zones if all(own[a >> 1, b >> 1] for a, b in zone)],
        [(x - c0, zz - r0, w) for x, zz, w in lv.hidden if inside(x, zz)],
        [(x - c0, zz - r0) for x, zz in lv.powerups if inside(x, zz)],
        tuple(e for e, on in zip("NSWE", (r0 == 0, r1 == 64, c0 == 0, c1 == 64)) if on), (r0, c0),
        [(t.x0 / 2 - c0, t.z0 / 2 - r0, (t.x1 + 1) / 2 - c0, (t.z1 + 1) / 2 - r0, t.flags & 15 if t.flags >> 8 else 0) for t in lv.tunnels
         if inside((t.x0 + t.x1 + 1) / 4, (t.z0 + t.z1 + 1) / 4)])
