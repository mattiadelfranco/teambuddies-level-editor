"""Is a level fair, playable and like the game's own? Measured the same way on both."""
import heapq
from collections import Counter

import numpy as np

from . import extras
from .canvas import TAKEN, shut
from .level import CORNERS, steep
from . import size as SZ

SLOW = {3: 1.6, 5: 1.6, 1: 1.2}      # surfaces that cost a walker more: water, mud, ice


def walks(height, surface, start):
    """tiles walked from a place to every tile (inf: cannot be reached)"""
    wall = shut(height, surface)[::2, ::2]
    s = surface[::2, ::2] & 15
    cost = np.ones((SZ.N, SZ.N))
    for k, v in SLOW.items():
        cost[s == k] = v
    wall, cost = wall.tolist(), cost.tolist()
    far = [[float("inf")] * SZ.N for _ in range(SZ.N)]
    x, z = int(start[0]), int(start[1])
    far[z][x] = 0
    todo = [(0, z, x)]
    while todo:
        d, r, c = heapq.heappop(todo)
        if d > far[r][c]:
            continue
        for a, b, n in ((0, 1, 1), (1, 0, 1), (0, -1, 1), (-1, 0, 1), (1, 1, 1.414), (1, -1, 1.414), (-1, 1, 1.414), (-1, -1, 1.414)):
            y, q = r + a, c + b
            if 0 <= y < SZ.N and 0 <= q < SZ.N and not wall[y][q] and (n == 1 or not (wall[r][q] or wall[y][c])):
                e = d + n * cost[y][q]
                if e < far[y][q]:
                    far[y][q] = e
                    heapq.heappush(todo, (e, y, q))
    return np.array(far)


def middles(zones):
    return [tuple(np.mean(z, 0)[::-1] / 2 + .25) for z in zones]


def play(height, surface, pads, zones):
    """distances that decide a battle: per base to the nearest enemy base, to the nearest and to all crate zones"""
    maps = [walks(height, surface, p) for p in pads]
    zs = middles(zones)

    def to(m, p):
        return m[min(int(p[1]), SZ.N - 1), min(int(p[0]), SZ.N - 1)]
    enemy = [min([to(m, q) for j, q in enumerate(pads) if j != i] or [0]) for i, m in enumerate(maps)]
    near = [min([to(m, z) for z in zs] or [0]) for m in maps]
    every = [sum(sorted(to(m, z) for z in zs)[:4]) for m in maps]
    return {"enemy": enemy, "crates": near, "all crates": every,
            "reach": float(np.isfinite(maps[0]).mean() / max((~shut(height, surface)).mean(), .01))}


def empty(canvas, most=14):
    """the stretches of plain, level ground with nothing on them wider than `most` tiles: [(x, z, side)], the widest
    first, of squares that do not overlap. On the game's maps a screen always shows something."""
    h = canvas.height
    side = canvas.look.shape[0]
    full = (canvas.use != 0) | (np.ptp(np.stack([h[:-1, :-1], h[:-1, 1:], h[1:, :-1], h[1:, 1:]]), 0) > 0)
    full |= (canvas.surface.reshape(side, 2, side, 2) & 15).any((1, 3))
    for p in canvas.props:
        full[min(int(p.z), side - 1), min(int(p.x), side - 1)] = True
    for x, z in canvas.pads:
        full[int(z) - 1:int(z) + 1, int(x) - 1:int(x) + 1] = True
    out = []
    while True:
        best = np.zeros((side, side), int)              # the side of the largest empty square ending at each tile
        for r in range(side):
            for c in range(side):
                if not full[r, c]:
                    best[r, c] = 1 + (min(best[r - 1, c], best[r, c - 1], best[r - 1, c - 1]) if r and c else 0)
        n = int(best.max())
        if n <= most or len(out) >= 6:
            return out
        r, c = np.argwhere(best == n)[0]
        out.append((int(c) - n / 2 + .5, int(r) - n / 2 + .5, n))
        full[r - n + 1:r + 1, c - n + 1:c + 1] = True


def style(look, height, material, edges, props):
    """how a level is drawn, as numbers: shares of the map, counts"""
    known = Counter(look.ravel().tolist())
    side = look.shape[0]                 # the game's levels are 64 tiles a side, the one being made SZ.N
    h = np.stack([height[a:a + side, b:b + side] for a, b in CORNERS])
    same = (h == h[0]).all(0)
    fill = sum(n for k, n in known.items() if k in material) / (side * side)
    edge = sum(n for k, n in known.items() if k in edges) / (side * side)
    return {"plain": fill, "edges": edge, "pictures": 1 - fill - edge, "blocked": float(steep(height).mean()),
            "level": float(same.mean()), "looks": len(known) / 60, "high": float((height > np.median(height) + 12).mean()),
            "low": float((height < np.median(height) - 2).mean()), "props": len(props) / 40 * 4096 / (side * side)}


def of_level(level, ground):
    return style(level.look, level.height, ground.material, ground.edges, level.props)


def of_canvas(canvas, kit):
    return style(canvas.look, canvas.height, kit.ground.material, kit.ground.edges, canvas.props)


def spread(values):
    """how unequal: 0 = the same for every team"""
    if not np.isfinite(values).all():
        return 9
    return (max(values) - min(values)) / max(np.mean(values), 1) if values else 0


def problems(canvas, now):
    """what makes a level unfit to be played, in words; empty when it is fine"""
    out = []
    if not np.isfinite(now["enemy"]).all():
        out.append("a base cannot be reached")
    if not np.isfinite(now["crates"]).all() or not np.isfinite(now["all crates"]).all():
        out.append("crates fall where a team cannot go")
    if now["enemy"] and min(now["enemy"]) < 14:
        out.append("two bases are too close")
    if spread(now["enemy"]) > .3 or spread(now["all crates"]) > .3:
        out.append("some teams start nearer to the crates or to an enemy")
    walk = walks(canvas.height, canvas.surface, canvas.pads[0])
    if not all(np.isfinite(walk[min(int(p[1]), SZ.N - 1), min(int(p[0]), SZ.N - 1)]) for p in [*canvas.points, *canvas.pens]):
        out.append("a flag or a pen cannot be reached")
    for x, z in canvas.pads:
        h = canvas.height[int(z) - 1:int(z) + canvas.pad, int(x) - 1:int(x) + canvas.pad]
        if (h != h[0, 0]).any():
            out.append("a base is not on level ground")
    if now["reach"] < .6:
        out.append("much of the map cannot be reached")
    for _, flags, x0, z0, x1, z1 in canvas.tunnels:
        if not np.isfinite(walk[min(int((z0 + z1) / 2), SZ.N - 1), min(int((x0 + x1) / 2), SZ.N - 1)]):
            out.append("a launch pad cannot be reached, or throws where there is no way back")
    return out + extras.problems(canvas) + broken(canvas)


def broken(canvas):
    """tiles whose picture does not continue their neighbour's"""
    g, kit = canvas, canvas.kit
    n = 0
    for r in range(SZ.N):
        for c in range(SZ.N):
            k = int(g.look[r, c])
            if g.use[r, c] != TAKEN:
                continue
            for j, (a, b) in enumerate(CORNERS):
                m, have = kit.ground.corners.get((k, int(g.turn[r, c, j]))), g.at[r + a, c + b]
                n += have >= 0 and m is not None and m != have
    return [f"{n} corners do not match"] if n else []


def score(canvas, kit, goals, like=1):
    """lower is better: unlikeness to the world's own levels, as much as that counts, plus unfairness"""
    now = play(canvas.height, canvas.surface, canvas.pads, canvas.zones)
    bad = problems(canvas, now)
    mine = of_canvas(canvas, kit)
    far = {k: abs(v - goals[k][0]) / goals[k][1] for k, v in mine.items()}
    s = like * float(np.mean([min(v, 4) for v in far.values()])) + 2 * spread(now["enemy"]) + 2 * spread(now["all crates"]) + 5 * len(bad)
    return round(s, 6), bad, now, mine          # the best of several designs is the same one on every computer


def goals(kit, read):
    """per measure the world's middle value and how much its levels differ"""
    rows = [of_level(*read(e)) for e in kit.world.entries]
    return {k: (float(np.median([r[k] for r in rows])), float(np.std([r[k] for r in rows])) + .04) for k in rows[0]}
