#!/usr/bin/env python3
"""Trial of the HD look: packs the port's own drawings of weapons and other things for game/hd/models/hd_arms.cpp.

  hd_arms.py PACKAGE.json.gz... PLACES.json OUT.bin

PACKAGE: the drawings (hd-test/armi-oggetti), triangles with one colour per part. PLACES: for each of them the game's meshes it stands
for, by the hash of their data, and how it lies in the mesh's own axes. The faces of each are put in a tree that gives their order from
any side (the renderers have no depth buffer).
"""
import gzip, json, math, random, struct, sys

sub = lambda a, b: [x - y for x, y in zip(a, b)]
dot = lambda a, b: sum(x * y for x, y in zip(a, b))
cross = lambda a, b: [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]]


def norm(a):
    n = math.sqrt(dot(a, a))
    return [x / n for x in a] if n > 1e-9 else [0, 0, 0]


UNIT = 162.9
TEAM = {"#de3e20": 2, "#961c22": 4}  # the red team's cloth and band: any team's own there


def placed(parts, place, keep=lambda n, q: True):
    """Triangles [corner, normal, hull] by look, in the mesh's own axes; hull: a corner's way out for the ink, longer where it is sharp."""
    R, o = place["R"], place["o"]
    turn = lambda v: [dot(r, v) for r in R]
    S, move = place.get("S", [1, 1, 1]), place.get("move", [0, 0, 0])  # its size against the drawing's, how far from there
    size = lambda v: [a * b + c for a, b, c in zip(v, S, move)]
    slant = lambda v: [a / b for a, b in zip(v, S)]
    key = lambda v: tuple(round(x, 1) for x in v)
    out = []
    for n, q in enumerate(parts):
        if not keep(n, q):
            continue
        tri, faces, hull = [], {}, {}
        for i in range(0, len(q["pos"]), 9):
            p = [[a * UNIT + b for a, b in zip(turn(size(q["pos"][i + k:i + k + 3])), o)] for k in (0, 3, 6)]
            m = [norm(turn(slant(q["normal"][i + k:i + k + 3]))) for k in (0, 3, 6)]
            f = norm(cross(sub(p[1], p[0]), sub(p[2], p[0])))
            if f == [0, 0, 0]:
                continue
            if dot(f, [sum(x) for x in zip(*m)]) < 0:
                p, m, f = p[::-1], m[::-1], [-x for x in f]
            tri.append((p, m))
            for v in p:
                faces.setdefault(key(v), set()).add(tuple(round(x, 2) for x in f))
        for k, s in faces.items():
            a = norm([sum(x) for x in zip(*s)])
            c = sum(dot(a, f) for f in s) / len(s)
            hull[k] = [x * min(1.9, 1 / max(c, 0.3)) for x in a]
        rgb = [int(q["color"][i:i + 2], 16) for i in (1, 3, 5)]
        look = (*rgb, round(q["a"] * 255), (1 if q["ink"] else 0) | (TEAM.get(q["color"], 0) if place.get("team") else 0))
        out.append((look, [[(v, w, hull[key(v)]) for v, w in zip(p, m)] for p, m in tri]))
    return out


# ---------------------------------------------------------------- the order of the faces
EPS = 0.35


def plane(p):
    n = [0, 0, 0]
    for i in range(1, len(p) - 1):
        n = [a + b for a, b in zip(n, cross(sub(p[i][0], p[0][0]), sub(p[i + 1][0], p[0][0])))]
    n = norm(n)
    return n, dot(n, p[0][0])


def tree(faces, rnd, tries=24, dear=6):
    """[(faces here, front, back)...], children as numbers, -1: none. A face: (look, corners, its plane)."""
    nodes = []
    todo = [(faces, None)]
    while todo:
        fs, where = todo.pop()
        me = len(nodes)
        if where:
            nodes[where[0]][where[1]] = me
        best = None
        for c in ([fs[0]] if len(fs) == 1 else rnd.sample(fs, min(tries, len(fs)))):
            n, d = c[2]
            cut = f = b = 0
            for q in fs:
                s = [dot(n, v[0]) - d for v in q[1]]
                a, z = max(s) > EPS, min(s) < -EPS
                cut += a and z
                f += a and not z
                b += z and not a
            score = cut * dear + abs(f - b)
            if best is None or score < best[0]:
                best = (score, c)
        n, d = best[1][2]
        here, front, back = [], [], []
        for q in fs:
            s = [dot(n, v[0]) - d for v in q[1]]
            a, z = max(s) > EPS, min(s) < -EPS
            if q is best[1] or not a and not z:
                here.append(q)
            elif not z:
                front.append(q)
            elif not a:
                back.append(q)
            else:
                P, N = [], []
                for i, v in enumerate(q[1]):
                    w, x, y = q[1][(i + 1) % len(q[1])], s[i], s[(i + 1) % len(q[1])]
                    if x >= -EPS:
                        P.append(v)
                    if x <= EPS:
                        N.append(v)
                    if x > EPS and y < -EPS or x < -EPS and y > EPS:
                        t = x / (x - y)
                        m = tuple([a + (b - a) * t for a, b in zip(g, h)] for g, h in zip(v, w))
                        P.append(m)
                        N.append(m)
                if len(P) > 2:
                    front.append((q[0], P, q[2]))
                if len(N) > 2:
                    back.append((q[0], N, q[2]))
        nodes.append([here, -1, -1, n, d])
        if front:
            todo.append((front, (me, 1)))
        if back:
            todo.append((back, (me, 2)))
    return nodes


def packed(name, place, flags, parts, **how):
    looks, faces = [], []
    for look, tri in parts:
        if look not in looks:
            looks.append(look)
        for t in tri:
            pl = plane(t)
            if pl[0] != [0, 0, 0]:
                faces.append((looks.index(look), t, pl))
    nodes = tree(faces, random.Random(1), **how)
    # one corner once, whatever faces it is of
    pts, seen, body = [], {}, b""
    small = lambda v, k, top: max(-top, min(top, round(v * k)))
    polys = 0
    for here, f, b, n, d in nodes:
        body += struct.pack("<4f2h2H", *n, d, f, b, len(here), 0)
        for look, p, pl in here:
            polys += len(p) - 2
            body += struct.pack("<BB", look | (128 if dot(pl[0], n) < 0 else 0), len(p))
            for v, m, h in p:
                raw = struct.pack("<3h3b3b", *(small(x, 16, 32767) for x in v), *(small(x, 127, 127) for x in m), *(small(x, 64, 127) for x in h))
                body += struct.pack("<H", seen.setdefault(raw, len(seen)))
                if len(seen) > len(pts):
                    pts.append(raw)
    assert len(pts) < 65536 and len(nodes) < 32768, name
    head = struct.pack("<IH4s4H", int(place["hash"], 16), place["at"], bytes.fromhex(place["tag"]), flags, len(looks), len(pts), len(nodes))
    if flags & LAST:  # its underside, looking down; the plane between the seat and the hood
        n, z = [-r[1] for r in place["R"]], [r[2] for r in place["R"]]
        head += struct.pack("<8f", *n, dot(n, place["o"]) - 1.55 * UNIT, *z, dot(z, place["o"]) + 0.6 * UNIT)
    return "%-22s %s  %4d faces -> %4d, %4d corners, %4d nodes" % (name, place["hash"], len(faces), polys, len(pts), len(nodes)), head + b"".join(struct.pack("<5B", *x) for x in looks) + b"".join(pts) + body


HALO, BELT, LAST, STUCK = 1, 2, 4, 8
BELTS = ["toy/%d/back" % i for i in (39, 113, 124, 125, 137, 138)]  # they go around the body


def one(job):
    name, place, parts, flags = job
    return packed(name, place, flags, placed(parts, place))


def main(*args):
    from multiprocessing import Pool
    *packages, places, out = args
    new, jobs = {}, []
    for p in packages:
        d = json.load(gzip.open(p))
        for name, m in d.get("models", d).items():
            new[name] = m if isinstance(m, dict) else {"outline2": False, "parts": m}
    for key, where in json.load(open(places)).items():
        for w in where:
            m = new.get(w.get("of", key))
            if not m:
                print("no drawing:", key)
                continue
            parts = [m["parts"][i] for i in w["parts"]] if "parts" in w else m["parts"]
            jobs.append((key, w, parts, (HALO if w.get("halo", m["outline2"]) else 0) | (BELT if key in BELTS else LAST if key.startswith("turret/") and key.endswith("/body") else STUCK if key.startswith("turret/") and key.endswith("/barrel") else 0)))
    done, unique = set(), []
    for j in jobs:
        k = (j[1]["hash"], j[1]["tag"])
        if k not in done:
            done.add(k)
            unique.append(j)
    with Pool(6) as pool:
        models = pool.map(one, unique, 1)
    print("\n".join(m[0] for m in models))
    with open(out, "wb") as f:
        f.write(b"TBHA" + struct.pack("<I", len(models)) + b"".join(m[1] for m in models))
    print(len(models), "models", sum(len(m[1]) for m in models), "bytes")


if __name__ == "__main__":
    main(*sys.argv[1:])
