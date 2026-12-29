#!/usr/bin/env python3
"""Makes a weapon set's own HD drawing of a weapon (docs/TBWEAPONS_FORMAT.md, "hd_models") from a Wavefront OBJ file.

  hd_arm_obj.py MODEL.obj HASH [--dat hd/hd_arms.dat] [--axes x,y,z] [--scale 1.0] [--no-ink]
                [--texture PICTURE.png] [--colors 48]

HASH: the game's mesh the drawing stands for, as hd/hd_arms.dat names it (eight hex digits). The model is laid where the
port's own drawing for that mesh lies: the middle of its box on the middle of that one's, as large as fits in it.
--axes says which of the model's axes each of the mesh's three is, with a minus to turn one round (default: the longest
on the longest, and so on). Each material of the OBJ is a part in one flat colour, its Kd in the MTL file beside it.
--texture paints the model with a picture (PNG, 8 bits, not interlaced) by the OBJ's own texture coordinates: the HD
look draws flat colours, so the faces are cut into small ones, each in the picture's colour there, of at most --colors
colours in all; they are cut as small as the record's size allows.
Prints the line for "hd_models": the hash and the drawing as base64.
"""
import base64, json, os, struct, sys, zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hd_arms

MAX_BYTES = 192 * 1024  # game/battle/weapons/weapon_set.cpp
ROW = 64  # among a drawing's flags: tools/shapes/solid.py
DRAWINGS = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "hd", "hd_arms.dat")


def boxes(dat):
    """The box each drawing of a file of drawings lies in, by its mesh's hash: (lowest corner, highest corner)."""
    out, at = {}, 8
    magic, count = struct.unpack_from("<II", dat, 0)
    if magic != 0x41484254:
        raise ValueError("not a file of drawings")
    for _ in range(count):
        mesh, _at, _tag, flags, looks, corners, nodes = struct.unpack_from("<IH4s4H", dat, at)
        at += 18 + 5 * looks
        pts = [struct.unpack_from("<3h", dat, at + 12 * i) for i in range(corners)]
        at += 12 * corners
        for _ in range(nodes):
            faces = struct.unpack_from("<H", dat, at + 20)[0]
            at += 24
            for _ in range(faces):
                at += 2 + 2 * dat[at + 1]
        if flags & ROW:  # a track's pieces or a wheel's turns, and where they are at each step: hd_arms.cpp's read_row()
            _faces, times, steps = struct.unpack_from("<3H", dat, at)
            at += 10 + 24 * times * steps
        if pts and mesh not in out:
            out[mesh] = ([min(p[k] for p in pts) / 16 for k in range(3)], [max(p[k] for p in pts) / 16 for k in range(3)])
    return out


def read_png(path):
    """png_rows() of that file."""
    with open(path, "rb") as f:
        return png_rows(f.read())


def png_rows(d):
    """(width, height, rows of (r, g, b) tuples) of a PNG of 8 bits a channel, not interlaced; alpha is left out."""
    if d[:8] != b"\x89PNG\r\n\x1a\n":
        raise ValueError("the texture is not a PNG file")
    at, head, pal, packed_ = 8, None, None, b""
    while at + 8 <= len(d):
        n, kind = struct.unpack_from(">I4s", d, at)
        body = d[at + 8:at + 8 + n]
        at += 12 + n
        if kind == b"IHDR":
            head = struct.unpack(">IIBBBBB", body)
        elif kind == b"PLTE":
            pal = [tuple(body[i:i + 3]) for i in range(0, len(body) - 2, 3)]
        elif kind == b"IDAT":
            packed_ += body
        elif kind == b"IEND":
            break
    if not head:
        raise ValueError("the texture has no header")
    w, h, depth, color, _, _, lace = head
    if depth != 8 or lace or color not in (0, 2, 3, 4, 6) or not 0 < w <= 1024 or not 0 < h <= 1024:
        raise ValueError("the texture must be a PNG of 8 bits a channel, not interlaced, 1024 pixels at most")
    n = {0: 1, 2: 3, 3: 1, 4: 2, 6: 4}[color]
    try:
        raw = zlib.decompress(packed_)
    except zlib.error:
        raise ValueError("the texture is damaged")
    if len(raw) < h * (1 + w * n):
        raise ValueError("the texture is cut short")
    rows, last = [], bytearray(w * n)
    for y in range(h):
        kind, line = raw[y * (1 + w * n)], bytearray(raw[y * (1 + w * n) + 1:(y + 1) * (1 + w * n)])
        for i in range(len(line)):
            a = line[i - n] if i >= n else 0
            b = last[i]
            c = last[i - n] if i >= n else 0
            if kind == 1:
                line[i] = (line[i] + a) & 255
            elif kind == 2:
                line[i] = (line[i] + b) & 255
            elif kind == 3:
                line[i] = (line[i] + (a + b) // 2) & 255
            elif kind == 4:
                pa, pb, pc = abs(b - c), abs(a - c), abs(a + b - 2 * c)
                line[i] = (line[i] + (a if pa <= pb and pa <= pc else b if pb <= pc else c)) & 255
            elif kind:
                raise ValueError("the texture is damaged")
        last = line
        if color == 3:
            if not pal or max(line) >= len(pal):
                raise ValueError("the texture's palette is missing")
            rows.append([pal[v] for v in line])
        elif color in (0, 4):
            rows.append([(line[x * n],) * 3 for x in range(w)])
        else:
            rows.append([tuple(line[x * n:x * n + 3]) for x in range(w)])
    return w, h, rows


def few(colors, most):
    """Each of the colours, as one of at most `most`: the boxes of a median cut, each one's mean."""
    boxes_ = [sorted(set(colors))]
    wide = lambda b: max(max(c[j] for c in b) - min(c[j] for c in b) for j in range(3)) if len(b) > 1 else -1
    while len(boxes_) < most:
        k = max(range(len(boxes_)), key=lambda i: wide(boxes_[i]))
        b = boxes_[k]
        if len(b) < 2:
            break
        j = max(range(3), key=lambda j: max(c[j] for c in b) - min(c[j] for c in b))
        b.sort(key=lambda c: c[j])
        boxes_[k:k + 1] = [b[:len(b) // 2], b[len(b) // 2:]]
    out = {}
    for b in boxes_:
        mean = tuple(round(sum(c[j] for c in b) / len(b)) for j in range(3))
        for c in b:
            out[c] = mean
    return out


def painted(tris, picture, step, most):
    """The textured triangles [((x, y, z), (u, v)) * 3] as parts in flat colours: cut until no side is longer than `step`
    pixels of the picture, each piece in the picture's colour at its middle."""
    w, h, rows = picture
    at = lambda u, v: rows[min(h - 1, max(0, int((1 - min(max(v, 0), 1)) * h)))][min(w - 1, max(0, int(min(max(u, 0), 1) * w)))]
    mid = lambda a, b: (tuple((a[0][k] + b[0][k]) / 2 for k in range(3)), tuple((a[1][k] + b[1][k]) / 2 for k in range(2)))
    long_ = lambda a, b: max(abs(a[1][0] - b[1][0]) * w, abs(a[1][1] - b[1][1]) * h)
    pieces, todo = [], list(tris)
    while todo:
        a, b, c = todo.pop()
        sides = (long_(a, b), long_(b, c), long_(c, a))
        k = max(range(3), key=lambda i: sides[i])
        if sides[k] <= step:
            pieces.append((at((a[1][0] + b[1][0] + c[1][0]) / 3, (a[1][1] + b[1][1] + c[1][1]) / 3), [a[0], b[0], c[0]]))
            continue
        if k == 0:
            m = mid(a, b)
            todo += [(a, m, c), (m, b, c)]
        elif k == 1:
            m = mid(b, c)
            todo += [(a, b, m), (a, m, c)]
        else:
            m = mid(c, a)
            todo += [(a, b, m), (m, b, c)]
        if len(todo) + len(pieces) > 20000:
            raise ValueError("the model is cut into too many pieces")
    one = few([c for c, _ in pieces], most)
    parts = {}
    for c, t in pieces:
        parts.setdefault("#%02x%02x%02x" % one[c], []).append(t)
    return list(parts.items())


def read_obj(path, textured=None):
    """[(colour "#rrggbb", [triangle of three (x, y, z)]...)...], a part for each material. With a list as `textured`,
    its triangles with their texture coordinates go there: [((x, y, z), (u, v)) * 3]."""
    colors, parts, points, now = {}, {}, [], "#b4b4b4"
    uvs = []
    folder = os.path.dirname(os.path.abspath(path))
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            w = line.split()
            if not w:
                continue
            if w[0] == "mtllib":
                name = None
                try:
                    with open(os.path.join(folder, os.path.basename(line.split(None, 1)[1].strip())), encoding="utf-8", errors="replace") as m:
                        for l in m:
                            x = l.split()
                            if x[:1] == ["newmtl"]:
                                name = l.split(None, 1)[1].strip()
                            elif x[:1] == ["Kd"] and name is not None:
                                colors[name] = "#%02x%02x%02x" % tuple(max(0, min(255, round(float(v) * 255))) for v in x[1:4])
                except OSError:
                    pass
            elif w[0] == "usemtl":
                now = colors.get(line.split(None, 1)[1].strip(), "#b4b4b4")
            elif w[0] == "v":
                points.append([float(v) for v in w[1:4]])
            elif w[0] == "vt":
                uvs.append([float(v) for v in w[1:3]])
            elif w[0] == "f":
                ids = [int(v.split("/")[0]) for v in w[1:]]
                p = [points[i - 1 if i > 0 else i] for i in ids]
                for k in range(1, len(p) - 1):
                    parts.setdefault(now, []).append([p[0], p[k], p[k + 1]])
                if textured is not None:
                    if any(len(v.split("/")) < 2 or not v.split("/")[1] for v in w[1:]):
                        raise ValueError("the model has faces without texture coordinates: it cannot take a texture")
                    t = [int(v.split("/")[1]) for v in w[1:]]
                    q = [(tuple(a), tuple(uvs[i - 1 if i > 0 else i])) for a, i in zip(p, t)]
                    for k in range(1, len(q) - 1):
                        textured.append((q[0], q[k], q[k + 1]))
    return list(parts.items())


def box_of(mesh, dat):
    """The box of the port's own drawing for that mesh, from the file of drawings."""
    with open(dat, "rb") as f:
        box = boxes(f.read()).get(mesh)
    if not box:
        raise ValueError("no drawing for mesh %08X in %s" % (mesh, dat))
    return box


def axes_of(text):
    """What --axes says: for each of the mesh's axes the model's (0, 1, 2) and 1, or -1 when it is turned round. None: nothing."""
    if not text:
        return None
    names = [a.strip() for a in text.split(",")]
    if sorted(a.lstrip("-+") for a in names) != ["x", "y", "z"]:
        raise ValueError("--axes names each of x, y and z once")
    return [("xyz".index(a.lstrip("-+")), -1 if a.startswith("-") else 1) for a in names]


def laying(pts, box, axes=None, scale=1.0):
    """How a model of these points is laid in `box`: what a point becomes, what a direction becomes, and whether that is a
    mirror image, whose faces go the other way round."""
    lo, hi = [min(p[k] for p in pts) for k in range(3)], [max(p[k] for p in pts) for k in range(3)]
    if axes is None:  # the longest on the longest
        mine, its = sorted(range(3), key=lambda k: hi[k] - lo[k]), sorted(range(3), key=lambda k: box[1][k] - box[0][k])
        axes = [0, 0, 0]
        for a, b in zip(mine, its):
            axes[b] = (a, 1)
    k = scale * min((box[1][b] - box[0][b]) / max(hi[a] - lo[a], 1e-9) for b, (a, _) in enumerate(axes))
    lay = lambda v: [(v[a] - (lo[a] + hi[a]) / 2) * s * k + (box[0][b] + box[1][b]) / 2 for b, (a, s) in enumerate(axes)]
    turn = lambda v: [v[a] * s for a, s in axes]
    odd = [a for a, _ in axes] not in ([0, 1, 2], [1, 2, 0], [2, 0, 1])
    return lay, turn, (axes[0][1] * axes[1][1] * axes[2][1] < 0) != odd


def drawing(parts, mesh, box, axes=None, scale=1.0, ink=True):
    """The drawing's record for hd_arms.dat, the model laid in `box`."""
    pts = [v for _, tris in parts for t in tris for v in t]
    if not pts:
        raise ValueError("the model has no faces")
    lay, _, flip = laying(pts, box, axes, scale)
    place = {"hash": "%08X" % mesh, "at": 0, "tag": "00000000", "R": [[1, 0, 0], [0, 1, 0], [0, 0, 1]], "o": [0, 0, 0], "S": [1 / hd_arms.UNIT] * 3}
    made = []
    for color, tris in parts:
        pos, normal = [], []
        for t in tris:
            p = [lay(v) for v in t]
            if flip:
                p = p[::-1]
            n = hd_arms.norm(hd_arms.cross(hd_arms.sub(p[1], p[0]), hd_arms.sub(p[2], p[0])))
            for v in p:
                pos += v
                normal += n
        made.append({"pos": pos, "normal": normal, "color": color, "a": 0.62, "ink": ink})
    text, record = hd_arms.packed(os.path.basename(str(mesh)), place, 0, hd_arms.placed(made, place), tries=40)
    if len(record) > MAX_BYTES:
        raise ValueError("the drawing is %d bytes, more than the %d a set takes: a model with fewer faces" % (len(record), MAX_BYTES))
    return record


def main(argv):
    args, opts = [], {"--dat": DRAWINGS, "--axes": None, "--scale": "1", "--texture": None, "--colors": "48"}
    ink, i = True, 1
    while i < len(argv):
        if argv[i] == "--no-ink":
            ink = False
        elif argv[i] in opts and i + 1 < len(argv):
            opts[argv[i]] = argv[i + 1]
            i += 1
        else:
            args.append(argv[i])
        i += 1
    if len(args) != 2:
        print(__doc__)
        return 2
    mesh = int(args[1], 16)
    box = box_of(mesh, opts["--dat"])
    axes = axes_of(opts["--axes"])
    if opts["--texture"]:
        most = int(opts["--colors"])
        if not 1 <= most <= 200:
            raise ValueError("--colors is 1 to 200")
        tris, picture, record = [], read_png(opts["--texture"]), None
        read_obj(args[0], tris)
        step = max(picture[0], picture[1]) / 16.0  # ever coarser until the record fits
        while record is None:
            try:
                record = drawing(painted(tris, picture, step, most), mesh, box, axes, float(opts["--scale"]), ink)
            except ValueError as e:
                if ("bytes" not in str(e) and "pieces" not in str(e)) or step > 4 * max(picture[0], picture[1]):
                    raise
                step *= 1.4
    else:
        record = drawing(read_obj(args[0]), mesh, box, axes, float(opts["--scale"]), ink)
    print(json.dumps({"%08X" % mesh: base64.b64encode(record).decode()}))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except (ValueError, OSError) as e:
        print("error:", e)
        sys.exit(1)
