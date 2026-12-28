#!/usr/bin/env python3
"""Makes a weapon set's own HD model with a picture on it (docs/TBWEAPONS_FORMAT.md, "hd_textured") from a Wavefront OBJ file
and a PNG.

  hd_textured_obj.py MODEL.obj PICTURE.png HASH [--dat hd/hd_arms.dat] [--axes x,y,z] [--scale 1.0] [--no-outline]

HASH: the game's mesh the model stands for, as hd/hd_arms.dat names it (eight hex digits). The model is laid where the port's
own drawing for that mesh lies: the middle of its box on the middle of that one's, as large as fits in it. --axes says which
of the model's axes each of the mesh's three is, with a minus to turn one round (default: the longest on the longest, and so on).
Every face needs texture coordinates. The OBJ's normals say how the light falls; without them faces that meet at less than
SMOOTH_UNDER degrees are smooth. The materials of the OBJ are not read: the one picture is on all of it.
Prints the line for "hd_textured": the hash and the model as base64.
"""
import base64, json, math, os, struct, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hd_arm_obj
import hd_arms

# runtime/hd_textured.cpp reads what is written here
MAGIC, VERSION, OUTLINE = b"TBHT", 1, 1
HEADER = "<4sHHBBHIII3f3f"
POINT = "<3H3bB2h"
SHORT_CORNERS = 65536   # up to so many points, a corner is two bytes
MOST_REPEATS = 255      # how often the picture lies side by side at most
DIMMEST = 158           # how light a face turned away from the light is, of 255: as the port's own weapons
SMOOTH_UNDER = 40       # degrees


def read_obj(path):
    """The model's triangles: three corners each, a corner being (place, texture coordinates, normal or None)."""
    places, textures, normals, triangles = [], [], [], []
    pick = lambda values, text: values[int(text) - 1 if int(text) > 0 else int(text)]
    with open(path, encoding="utf-8", errors="replace") as f:
        for line in f:
            words = line.split()
            if not words:
                continue
            if words[0] == "v":
                places.append(tuple(float(v) for v in words[1:4]))
            elif words[0] == "vt":
                textures.append((float(words[1]), float(words[2]) if len(words) > 2 else 0.0))
            elif words[0] == "vn":
                normals.append(tuple(float(v) for v in words[1:4]))
            elif words[0] == "f":
                corners = []
                for word in words[1:]:
                    parts = word.split("/") + ["", ""]
                    if not parts[1]:
                        raise ValueError("the model has faces without texture coordinates")
                    corners.append((pick(places, parts[0]), pick(textures, parts[1]), pick(normals, parts[2]) if parts[2] else None))
                triangles += [(corners[0], corners[k], corners[k + 1]) for k in range(1, len(corners) - 1)]
    if not triangles:
        raise ValueError("the model has no faces")
    return triangles


def facing(triangle):
    """The way a triangle faces, as long as twice its area."""
    a, b, c = (corner[0] for corner in triangle)
    return hd_arms.cross(hd_arms.sub(b, a), hd_arms.sub(c, a))


def with_normals(triangles):
    """The same triangles, every corner with a normal of length one."""
    at_place = {}
    for t in triangles:
        n = facing(t)
        for corner in t:
            at_place.setdefault(corner[0], []).append(n)
    smooth = math.cos(math.radians(SMOOTH_UNDER))
    length = lambda n: math.sqrt(sum(v * v for v in n))
    out = []
    for t in triangles:
        own = facing(t)
        corners = []
        for place, texture, normal in t:
            if normal is None or length(normal) == 0:
                near = [n for n in at_place[place] if sum(a * b for a, b in zip(n, own)) >= smooth * length(n) * length(own)]
                normal = [sum(n[k] for n in near) for k in range(3)]
            size = length(normal) or 1.0
            corners.append((place, texture, tuple(v / size for v in normal)))
        out.append(tuple(corners))
    return out


def laid(triangles, box, axes=None, scale=1.0):
    """The triangles in the mesh's own axes, in the middle of `box`."""
    lay, turn, mirrored = hd_arm_obj.laying([corner[0] for t in triangles for corner in t], box, axes, scale)
    out = [tuple((lay(place), texture, turn(normal)) for place, texture, normal in t) for t in triangles]
    return [t[::-1] for t in out] if mirrored else out


def picture_only(png):
    """The PNG without what is not the picture: when it was made, with what program, by whom."""
    out, at = png[:8], 8
    while at + 12 <= len(png):
        size, kind = struct.unpack_from(">I4s", png, at)
        if kind in (b"IHDR", b"PLTE", b"tRNS", b"IDAT", b"IEND"):
            out += png[at:at + 12 + size]
        at += 12 + size
    return out


def record(triangles, png, outline=True):
    """The model's bytes, from triangles with normals in the mesh's own axes."""
    places = [corner[0] for t in triangles for corner in t]
    lowest = [min(p[k] for p in places) for k in range(3)]
    size = [max(p[k] for p in places) - lowest[k] for k in range(3)]
    furthest = max(abs(v) for t in triangles for _, texture, _ in t for v in (texture[0], 1 - texture[1]))
    repeats = max(1, math.ceil(furthest - 1e-6))
    if repeats > MOST_REPEATS:
        raise ValueError("the picture lies side by side more than %d times" % MOST_REPEATS)

    in_box = lambda p: [round(65535 * (p[k] - lowest[k]) / size[k]) if size[k] > 0 else 0 for k in range(3)]
    in_picture = lambda t: [max(-32767, min(32767, round(v / repeats * 32767))) for v in (t[0], 1 - t[1])]  # an OBJ's go up
    numbers, corners = {}, []
    for t in triangles:
        for place, texture, normal in t:
            point = struct.pack(POINT, *in_box(place), *(round(127 * v) for v in normal), 0, *in_picture(texture))
            corners.append(numbers.setdefault(point, len(numbers)))
    header = struct.pack(HEADER, MAGIC, VERSION, OUTLINE if outline else 0, DIMMEST, repeats, 0, len(numbers), len(corners), len(png), *lowest, *size)
    return header + b"".join(numbers) + struct.pack("<%d%s" % (len(corners), "H" if len(numbers) <= SHORT_CORNERS else "I"), *corners) + png


def main(argv):
    names, options, outline = [], {"--dat": hd_arm_obj.DRAWINGS, "--axes": None, "--scale": "1"}, True
    words = iter(argv[1:])
    for word in words:
        if word == "--no-outline":
            outline = False
        elif word in options:
            options[word] = next(words, "")
        else:
            names.append(word)
    if len(names) != 3:
        print(__doc__)
        return 2
    model, picture, mesh = names[0], names[1], int(names[2], 16)
    hd_arm_obj.read_png(picture)  # refuses one the game could not read
    with open(picture, "rb") as f:
        png = picture_only(f.read())
    triangles = laid(with_normals(read_obj(model)), hd_arm_obj.box_of(mesh, options["--dat"]), hd_arm_obj.axes_of(options["--axes"]), float(options["--scale"]))
    made = record(triangles, png, outline)
    if len(made) > hd_arm_obj.MAX_BYTES:
        raise ValueError("the model is %d bytes, %d of them its picture, more than the %d a set takes" % (len(made), len(png), hd_arm_obj.MAX_BYTES))
    print(json.dumps({"%08X" % mesh: base64.b64encode(made).decode()}))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except (ValueError, IndexError, OSError) as e:
        print("error:", e)
        sys.exit(1)
