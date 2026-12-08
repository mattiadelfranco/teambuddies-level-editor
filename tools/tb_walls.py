#!/usr/bin/env python3
"""
tb_walls.py - a level's collision lines (.CL2), its avoidance outlines (PLD block 7) and its zone map's no-go cells
(.PTH), made again from the terrain after the heights were edited, so that units stop at the new cliffs and walk
where the old ones were.

The algorithm is the PC port's (team-buddies-revival-pc runtime/level_gen.cpp, walls_build), which makes them for its
generated levels the way the game reads them:

- zone map (PTH, 128 x 128 half-cells, row = z): bit 0x10 = no-go. A cell whose four corners differ by 1024 (RAM
  height, = 16 in the PND's units) or more is no-go; the cells whose corners did not change keep their flags.
- what units cannot reach (no-go, and whatever it cuts off from the bases) is the obstacle; its border with the
  reachable half-cells is traced into lines (the free side on the right), open where they meet the map's edge.
- CL2: per line a shape: the wall 64 units inside the obstacle, its vertices at the terrain's height / 64, the edges'
  normals (4.12, to the free side) and each edge listed in every 4096-unit sector its box touches within 256 units.
- PLD block 7: per line the outline 384 units out on the free side (what the computer's units steer around).

Integers only, as the port does, so the bytes are the same everywhere.
The editor's save calls it (editor_server.py _rebuild_walls) when the heights changed.
"""
import glob
import os
import struct
import sys

N, U, W0, INSET, OUTSET, MARGIN, MAXV = 128, 256, -16384, 64, 384, 256, 200
CLIFF = 1024     # RAM height units


def fdiv(a, b):
    return a // b


def round_div(n, d):          # half to even
    if d < 0:
        n, d = -n, -d
    q = n // d
    r2 = (n - q * d) * 2
    if r2 > d or (r2 == d and q & 1):
        q += 1
    return q


def isqrt(n):
    if n <= 0:
        return 0
    x = int(n ** 0.5)
    while x * x > n:
        x -= 1
    while (x + 1) * (x + 1) <= n:
        x += 1
    return x


def hyp(a, b):
    if a == 0:
        return abs(b)
    if b == 0:
        return abs(a)
    n = a * a + b * b
    s = isqrt(n)
    return s + 1 if n - s * s > s else s     # (s + 0.5)^2 = s^2 + s + 0.25: above s^2 + s rounds up


def reachable(zm, seeds):
    seen = bytearray(N * N)
    st = []
    for c, r in seeds:
        k = r * N + c
        if 0 <= k < N * N and not zm[k] & 0x10 and not seen[k]:
            seen[k] = 1
            st.append(k)
    while st:
        k = st.pop()
        r, c = divmod(k, N)
        for rr, cc in ((r + 1, c), (r - 1, c), (r, c + 1), (r, c - 1)):
            if 0 <= rr < N and 0 <= cc < N:
                kk = rr * N + cc
                if not seen[kk] and not zm[kk] & 0x10:
                    seen[kk] = 1
                    st.append(kk)
    return seen


def trace(free):
    M = N + 1
    seg = [[] for _ in range(M * M)]

    def pid(c, r):
        return c * M + r
    for r in range(N):
        for c in range(N):
            if free[r * N + c]:
                continue
            if c + 1 < N and free[r * N + c + 1]:
                seg[pid(c + 1, r)].append(pid(c + 1, r + 1))
            if c > 0 and free[r * N + c - 1]:
                seg[pid(c, r + 1)].append(pid(c, r))
            if r + 1 < N and free[(r + 1) * N + c]:
                seg[pid(c + 1, r + 1)].append(pid(c, r + 1))
            if r > 0 and free[(r - 1) * N + c]:
                seg[pid(c, r)].append(pid(c + 1, r))
    is_end = bytearray(M * M)
    left = 0
    for v in seg:
        if v:
            left += 1
        for e in v:
            is_end[e] = 1
    starts = [p for p in range(M * M) if seg[p] and not is_end[p]]
    lines = []

    def walk(p):
        nonlocal left
        line = [p]
        while seg[p]:
            outs = seg[p]
            if len(outs) > 1 and len(line) > 1:      # a pinch point: keep turning right
                prev = line[-2]
                dx, dz = p // M - prev // M, p % M - prev % M
                outs.sort(key=lambda q: -((q // M - p // M) * dz - (q % M - p % M) * dx))
            q = outs.pop(0)
            if not outs:
                left -= 1
            line.append(q)
            p = q
            if p == line[0]:
                break
        return line
    for p in starts:
        while seg[p]:
            lines.append(walk(p))
    lo = 0
    while left > 0:
        while not seg[lo]:
            lo += 1
        lines.append(walk(lo))
    out = []
    for li in lines:
        l = [(p // M, p % M) for p in li]
        keep = [l[0]]
        for k in range(1, len(l) - 1):
            if (l[k][0] - l[k - 1][0], l[k][1] - l[k - 1][1]) != (l[k + 1][0] - l[k][0], l[k + 1][1] - l[k][1]):
                keep.append(l[k])
        keep.append(l[-1])
        if keep[0] == keep[-1] and len(keep) > 2:
            a, b, c = keep[-2], keep[0], keep[1]
            if (b[0] - a[0]) * (c[1] - b[1]) == (b[1] - a[1]) * (c[0] - b[0]):
                keep = keep[1:-1] + [keep[1]]
        out.append(keep)
    return out


def normals(pts):
    ns = []
    for k in range(len(pts) - 1):
        dx, dz = pts[k + 1][0] - pts[k][0], pts[k + 1][1] - pts[k][1]
        L = abs(dx) + abs(dz)
        ns.append((int(dz / L), int(-dx / L)))
    return ns


def offset(pts, ns, closed, d):
    res = []
    n = len(ns)
    for k in range(len(pts)):
        if closed:
            n1, n2 = ns[n - 1 if k == 0 else k - 1], ns[k % n]
        else:
            n1, n2 = (ns[k - 1] if k > 0 else ns[0]), (ns[k] if k < n else ns[n - 1])
        sx, sz = n1[0] + n2[0], n1[1] + n2[1]
        dot = 1 + n1[0] * n2[0] + n1[1] * n2[1]
        f = int(d * 2 / dot) if dot > 0 else d
        res.append((pts[k][0] + int(sx * f / 2), pts[k][1] + int(sz * f / 2)))
    return res


def terrain64(hv, x, z):
    D, TOP = 512000, 63999 * 512
    fx = min(max((x + 16384) * 1000, 0), TOP)
    fz = min(max((z + 16384) * 1000, 0), TOP)
    i, j, u, v = fx // D, fz // D, fx % D, fz % D
    h = (hv[j][i] * (D - u) + hv[j][i + 1] * u) * (D - v) + (hv[j + 1][i] * (D - u) + hv[j + 1][i + 1] * u) * v
    return round_div(h, D * D * 64)


def walls_build(zm, seeds, hv):
    """(cl2 bytes, PLD block 7 bytes, free half-cells). seeds: the bases' half-cells (c, r); none: every walkable
    half-cell counts as reachable"""
    if not seeds:
        seeds = [(k % N, k // N) for k in range(N * N) if not zm[k] & 0x10]
    free = reachable(zm, seeds)
    shapes = bytearray()
    nshapes = 0
    outlines = []
    for lat in trace(free):
        closed = lat[0] == lat[-1]
        pts = [(c * U + W0, r * U + W0) for c, r in lat]
        if len(pts) <= MAXV:
            pieces = [pts]
        else:
            pieces = [pts[k:min(k + MAXV, len(pts))] for k in range(0, len(pts) - 1, MAXV - 1)]
        for piece in pieces:
            pc = closed and len(pieces) == 1
            ns = normals(piece)
            wall = offset(piece, ns, pc, -INSET)
            ring = piece[:-1] if pc else piece
            outl = offset(ring, ns, pc, OUTSET)
            oi = len(outlines)
            items = []
            for k, (x, z) in enumerate(outl):
                if pc:
                    a, b = ns[len(ns) - 1 if k == 0 else k - 1], ns[k]
                    nx = outl[(k + 1) % len(outl)]
                    items.append((x, z, (a[0] + b[0]) * 2048, (a[1] + b[1]) * 2048, hyp(nx[0] - x, nx[1] - z)))
                else:
                    ln = 46340 if k == len(outl) - 1 else hyp(outl[k + 1][0] - x, outl[k + 1][1] - z)
                    items.append((x, z, x // 256, z // 256, ln))
            outlines.append(items)
            verts = [(x, terrain64(hv, x, z), z) for x, z in wall]
            nring = len(ring)

            def ptof(v):
                return v % nring if pc else v
            lists = {}
            for a in range(len(verts) - 1):
                x0, x1 = sorted((verts[a][0], verts[a + 1][0]))
                z0, z1 = sorted((verts[a][2], verts[a + 1][2]))
                for r in range(8):
                    for c in range(8):
                        sx, sz = c * 4096 + W0, r * 4096 + W0
                        if x1 >= sx - MARGIN and x0 < sx + 4096 + MARGIN and z1 >= sz - MARGIN and z0 < sz + 4096 + MARGIN:
                            lists.setdefault(r * 8 + c, []).append((a, a + 1, ptof(a) | ptof(a + 1) << 8))
            shapes += struct.pack("<HBB", len(verts), len(lists), oi)
            for v in verts:
                shapes += struct.pack("<4h", v[0], v[1], v[2], 0)
            for n in ns:
                shapes += struct.pack("<4h", n[0] * 4096, 0, n[1] * 4096, 0)
            shapes += struct.pack("<4h", 0, 0, 0, 0)
            for slot in sorted(lists):
                l = lists[slot]
                shapes += struct.pack("<IBBH", 0, slot, oi, len(l))
                for a, b, w in l:
                    shapes += struct.pack("<BBH", a, b, w)
            nshapes += 1
    cl2 = struct.pack("<I", nshapes) + bytes(shapes)
    b7 = bytearray(struct.pack("<I", len(outlines)))
    for items in outlines:
        b7 += struct.pack("<HH", len(items), 0)
        for x, z, nx, nz, ln in items:
            b7 += struct.pack("<4hHH", x, z, nx, nz, ln, 0)
    return cl2, bytes(b7), free


def heights_ram(hm):
    """PND heights (65 x 65 s16, up) -> RAM heights (y down: -64 x)"""
    return [[-64 * hm[j * 65 + i] for i in range(65)] for j in range(65)]


def zone_map(old_zm, old_hm, hm):
    """the zone map after a terrain edit: cells whose corners changed get no-go from their slope, the rest as they were"""
    zm = bytearray(old_zm[:N * N])
    for j in range(64):
        for i in range(64):
            ks = ((j, i), (j, i + 1), (j + 1, i), (j + 1, i + 1))
            if all(old_hm[a * 65 + b] == hm[a * 65 + b] for a, b in ks):
                continue
            hs = [-64 * hm[a * 65 + b] for a, b in ks]
            steep = max(hs) - min(hs) >= CLIFF
            for a in range(2):
                for b in range(2):
                    k = (2 * j + b) * N + 2 * i + a
                    zm[k] = (zm[k] | 0x10) if steep else (zm[k] & ~0x10 & 0xFF)
    return bytes(zm)
