"""Outlines on the 65 x 65 grid corners, in the game's manner: straight sides, corners cut at 45 degrees."""
import numpy as np
from . import size as SZ
from .exact import cos, power, sin

Z, X = np.mgrid[:SZ.N + 1, :SZ.N + 1]


def regrid():
    """the corners of a map of the size set (size.set)"""
    global Z, X
    Z, X = np.mgrid[:SZ.N + 1, :SZ.N + 1]


def octagon(x, z, rx, rz=None):
    rz = rx if rz is None else rz
    dx, dz = abs(X - x), abs(Z - z)
    cut = min(rx, rz) * .58
    return (dx <= rx) & (dz <= rz) & (dx + dz <= rx + rz - cut)


def line(points, width):
    """a way along the points, its bends at 45 or 90 degrees"""
    out = np.zeros((SZ.N + 1, SZ.N + 1), bool)
    for (x0, z0), (x1, z1) in zip(points, points[1:]):
        dx, dz = x1 - x0, z1 - z0
        d = min(abs(dx), abs(dz))                       # the slanted part first, then the straight one
        xm, zm = x0 + np.sign(dx) * d, z0 + np.sign(dz) * d
        for (a, b), (c, e) in (((x0, z0), (xm, zm)), ((xm, zm), (x1, z1))):
            n = int(max(abs(c - a), abs(e - b)) * 2) + 1
            for t in np.linspace(0, 1, n):
                out |= octagon(a + (c - a) * t, b + (e - b) * t, width / 2)
    return out


def blob(x, z, w, h, rng):
    """an uneven patch about w x h: octagons side by side, as the game's woods and hills are"""
    out = np.zeros((SZ.N + 1, SZ.N + 1), bool)
    r = max(1.6, min(w, h) / 3.2)
    for _ in range(int(3 + w * h / (r * r * 5))):
        a, q = rng.uniform(0, 2 * np.pi), power(rng.uniform(0, 1), .5)
        out |= octagon(round(x + cos(a) * q * max(w / 2 - r, 0)), round(z + sin(a) * q * max(h / 2 - r, 0)),
                       r * rng.uniform(.8, 1.15))
    return smooth(out | octagon(x, z, max(w / 5, 1.5), max(h / 5, 1.5)))


def smooth(mask):
    """no spikes and no notches: every part and every gap at least five corners wide, its corners cut"""
    def spread(m):
        p = np.pad(m, 1, mode="edge")
        plus = p[1:-1, 1:-1] | p[:-2, 1:-1] | p[2:, 1:-1] | p[1:-1, :-2] | p[1:-1, 2:]
        p = np.pad(plus, 1, mode="edge")
        return np.logical_or.reduce([p[a:a + SZ.N + 1, b:b + SZ.N + 1] for a in range(3) for b in range(3)])

    def opened(m):
        return spread(~spread(~m))
    return ~opened(~opened(mask))


def polygon(points):
    """the grid corners inside an outline, its border too"""
    out = np.zeros((SZ.N + 1, SZ.N + 1), bool)
    for (x0, z0), (x1, z1) in zip(points, points[1:] + points[:1]):
        if z0 != z1:
            out ^= ((z0 > Z) != (z1 > Z)) & (X < (x1 - x0) * (Z - z0) / (z1 - z0) + x0)
    for a, b in zip(points, points[1:] + points[:1]):
        out |= line([a, b], 1) if a[0] == b[0] or a[1] == b[1] or abs(a[0] - b[0]) == abs(a[1] - b[1]) else False
    return smooth(out)


def rim(depth, rng, gaps=()):
    """the hills around the map: a scalloped border depth tiles wide on average, open at the gaps [(x, z, radius)]"""
    out = np.zeros((SZ.N + 1, SZ.N + 1), bool)
    d = depth
    for side in range(4):
        for t in np.arange(0, SZ.N + 1, 4):
            d = np.clip(d + rng.uniform(-3, 3), depth * .35, depth * 2)
            m = octagon(round(t + rng.uniform(-1, 1)), 0, 3.4, max(d, 1.6))
            out |= np.rot90(m, side)
    for x, z, r in gaps:
        out &= ~octagon(x, z, r)
    return smooth(out)


def around(mask, folds):
    """the shape and its copies turned about the map's middle: folds = 1, 2 (half turns) or 4 (quarter turns)"""
    out = mask.copy()
    for k in range(1, folds):
        out |= np.rot90(mask, k * 4 // folds)
    return out


def turn_place(x, z, k, folds):
    """the k-th copy of a place in tiles, turned clockwise"""
    for _ in range(k * 4 // folds):
        x, z = SZ.N - z, x
    return x, z


def from_plan(s, rng):
    """a region's outline: {"shape": round | square | long | blob | ring | way, "at": [x, z], "size": [w, h], ...}"""
    kind = s.get("shape", "blob")
    if kind == "way":
        return line(s["points"], s.get("width", 3))
    if kind == "polygon":
        return polygon([list(p) for p in s["points"]])
    x, z = s["at"]
    w, h = (s["size"] * 2)[:2] if isinstance(s["size"], list) else (s["size"], s["size"])
    if kind == "round":
        return octagon(x, z, w / 2, h / 2)
    if kind == "square":
        return (abs(X - x) <= w / 2) & (abs(Z - z) <= h / 2)
    if kind == "ring":
        inner = s.get("hole", min(w, h) * .55)
        m = octagon(x, z, w / 2, h / 2) & ~octagon(x, z, inner / 2)
        for gx, gz, r in s.get("gaps", []):
            m &= ~octagon(gx, gz, r)
        return m
    if kind == "blob":
        return blob(x, z, w, h, rng)
    raise ValueError(f"unknown shape {kind!r}: round, square, blob, ring or way")
