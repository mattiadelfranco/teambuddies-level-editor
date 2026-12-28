"""tb_shapes.py - a model built in the Weapon workshop (web/js/shapes.js) as a drawing of the game's HD look: a record of
hd_arms.dat, which a weapon set carries in "hd_models" (the port's docs/TBWEAPONS_FORMAT.md)."""
import struct

import hd_arms
import hd_textured_obj
from hd_arm_obj import MAX_BYTES

MAX_FACES = 4000
UNIT = 512                         # a tile, in the measure of the game's models


def record(mesh, faces, tries=24):
    """The drawing for the game's mesh of that number. faces: [[color "RRGGBB", team 0-2, low 0-255, line 0 or 1,
    [x, y, z, nx, ny, nz] * corners]], in tiles and y up, as the page has them; ValueError with "bytes" when it is too large"""
    if not 0 < len(faces) <= MAX_FACES:
        raise ValueError("The model has no faces." if not faces else "%d faces: more bytes than a weapon takes." % len(faces))
    looks = {}
    for color, team, low, line, v in faces:
        if not (len(color) == 6 and team in (0, 1, 2) and 0 <= low <= 255 and 18 <= len(v) <= 6 * 64 and len(v) % 6 == 0):
            raise ValueError("not a face")
        p = [[v[i] * UNIT, -v[i + 1] * UNIT, v[i + 2] * UNIT] for i in range(0, len(v), 6)]
        n = [hd_arms.norm([v[i + 3], -v[i + 4], v[i + 5]]) for i in range(0, len(v), 6)]
        if not all(abs(x) < 2000 for q in p for x in q):      # NaN too
            raise ValueError("A piece is too far from the weapon, or too large.")
        way = hd_arms.plane([(q,) for q in p])[0]
        if way == [0, 0, 0]:
            continue
        if hd_arms.dot(way, [sum(x) for x in zip(*n)]) < 0:
            p, n, way = p[::-1], n[::-1], [-x for x in way]
        key = (*(int(color[i:i + 2], 16) for i in (0, 2, 4)), int(low), (1 if line else 0) | team << 1)
        looks.setdefault(key, []).append((p, n, way))
    if len(looks) > 127:
        raise ValueError("More than 127 colours: use fewer.")
    near = lambda q: tuple(round(x, 1) for x in q)
    parts = []
    for key, all_ in looks.items():
        around = {}      # without a line around, none of them is needed
        for p, _, way in all_:
            for q in p:
                around.setdefault(near(q), set()).add(tuple(round(x, 2) for x in way))
        hull = {}
        for q, ways in around.items():      # a corner's way out for the line around, longer where it is sharp (hd_arms.placed)
            a = hd_arms.norm([sum(x) for x in zip(*ways)])
            hull[q] = [x * min(1.9, 1 / max(sum(hd_arms.dot(a, w) for w in ways) / len(ways), 0.3)) for x in a]
        parts.append((key, [[(q, m, hull[near(q)] if key[4] & 1 else (0, 0, 0)) for q, m in zip(p, n)] for p, n, _ in all_]))
    _, out = hd_arms.packed("built", {"hash": "%08X" % mesh, "at": 0, "tag": "00000000"}, 0, parts, tries=tries)
    if len(out) > MAX_BYTES:
        raise ValueError("%d bytes: more than the %d a weapon takes." % (len(out), MAX_BYTES))
    return out


def textured(faces, png, low=hd_textured_obj.DIMMEST, line=True):
    """The model with a picture on it, "hd_textured". faces: [[x, y, z, nx, ny, nz, u, v] * corners], as those of record(),
    u and v from the picture's top left; png: the picture; low: how light a face turned away from the light is; line: around it"""
    if not faces:
        raise ValueError("The model has no faces.")
    if not (type(low) is int and 0 <= low <= 255 and len(png) > 33 and png[:8] == b"\x89PNG\r\n\x1a\n" and png[24] == 8 and png[28] == 0
            and all(0 < x <= 1024 for x in struct.unpack_from(">II", png, 16))):
        raise ValueError("The picture can't be read.")
    triangles = []
    for v in faces:
        if not (24 <= len(v) <= 8 * 64 and len(v) % 8 == 0 and all(abs(x) < 2000 / UNIT for i in range(0, len(v), 8) for x in v[i:i + 3])
                and all(-1e-3 <= x <= 1.001 for i in range(0, len(v), 8) for x in v[i + 6:i + 8])):      # NaN too
            raise ValueError("A piece is too far from the weapon, or too large.")
        c = [((v[i] * UNIT, -v[i + 1] * UNIT, v[i + 2] * UNIT), (v[i + 6], 1 - v[i + 7]), tuple(hd_arms.norm([v[i + 3], -v[i + 4], v[i + 5]]))) for i in range(0, len(v), 8)]
        for k in range(1, len(c) - 1):
            t = (c[0], c[k], c[k + 1])
            way = hd_textured_obj.facing(t)
            if hd_arms.dot(way, way) > 1e-12:      # its corners go round the way its normals look
                triangles.append(t if hd_arms.dot(way, [sum(n) for n in zip(*(q[2] for q in t))]) >= 0 else t[::-1])
    if not triangles:
        raise ValueError("The model has no faces.")
    out = hd_textured_obj.record(triangles, hd_textured_obj.picture_only(png), line)
    out = out[:8] + bytes([low]) + out[9:]
    if len(out) > MAX_BYTES:
        raise ValueError("%d bytes: more than the %d a weapon takes." % (len(out), MAX_BYTES))
    return out
