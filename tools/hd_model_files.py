#!/usr/bin/env python3
"""Reads the 3D models people make, a Wavefront OBJ or a glTF binary (GLB, as Blender exports it), for the tools that turn them
into the HD look's models (hd_textured_obj.py, hd_scene_model.py).

Both give triangles of three corners, a corner being (place, texture coordinates, normal or None): x to the right, y up, z to
whoever looks, texture coordinates from the picture's lower left. A GLB also gives its picture, a PNG: that of its one textured
material, or one made of its materials' plain colours. Its animations and bones are left out: it is read as it stands.
"""
import json, os, struct, zlib

PNG_START = b"\x89PNG\r\n\x1a\n"
COLOUR_SIDE = 4     # pixels of a plain colour's square in a picture made of them
TRIANGLES = 4       # glTF's "mode"
# glTF's "componentType": how struct reads it, and what one is where it stands for a share
COMPONENTS = {5120: ("b", 127), 5121: ("B", 255), 5122: ("h", 32767), 5123: ("H", 65535), 5125: ("I", 1), 5126: ("f", 1)}
WIDTHS = {"SCALAR": 1, "VEC2": 2, "VEC3": 3, "VEC4": 4}


def read_obj(path):
    """The triangles of an OBJ. Every face needs texture coordinates."""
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


def png_head(png):
    """(width, height, bits a channel, kind of colour, 0, 0, interlaced) of a PNG."""
    if png[:8] != PNG_START or len(png) < 29:
        raise ValueError("the picture is not a PNG")
    return struct.unpack_from(">IIBBBBB", png, 16)


# ---------------------------------------------------------------- GLB
def png_of(width, height, rows):
    """A PNG of rows of RGB bytes."""
    chunk = lambda kind, body: struct.pack(">I", len(body)) + kind + body + struct.pack(">I", zlib.crc32(kind + body))
    head = struct.pack(">IIBBBBB", width, height, 8, 2, 0, 0, 0)
    return PNG_START + chunk(b"IHDR", head) + chunk(b"IDAT", zlib.compress(b"".join(b"\0" + row for row in rows), 9)) + chunk(b"IEND", b"")


def srgb(share):
    """A colour's share as glTF has it, by its light, as a picture's byte."""
    share = max(0.0, min(1.0, share))
    return round(255 * (12.92 * share if share <= 0.0031308 else 1.055 * share ** (1 / 2.4) - 0.055))


class Glb:
    def __init__(self, data):
        if data[:4] != b"glTF" or len(data) < 20:
            raise ValueError("the model is not a GLB file")
        self.scene, self.bytes, at = None, b"", 12
        while at + 8 <= len(data):
            size, kind = struct.unpack_from("<I4s", data, at)
            if kind == b"JSON":
                self.scene = json.loads(data[at + 8:at + 8 + size])
            elif kind == b"BIN\0":
                self.bytes = data[at + 8:at + 8 + size]
            at += 8 + size
        if self.scene is None:
            raise ValueError("the GLB file is damaged")
        packed = [e for e in self.scene.get("extensionsRequired", []) if e != "KHR_texture_transform"]
        if packed:
            raise ValueError("the GLB is saved with %s: export it without compression" % ", ".join(packed))

    def view(self, number):
        view = self.scene["bufferViews"][number]
        start = view.get("byteOffset", 0)
        return self.bytes[start:start + view["byteLength"]], view.get("byteStride")

    def values(self, number):
        """An accessor's values, a tuple each; of whole numbers only as many stand for one as fit."""
        accessor = self.scene["accessors"][number]
        if "sparse" in accessor or "bufferView" not in accessor:
            raise ValueError("the GLB has shapes stored as changes: apply them before exporting")
        data, stride = self.view(accessor["bufferView"])
        letter, one = COMPONENTS[accessor["componentType"]]
        layout = "<%d%s" % (WIDTHS[accessor["type"]], letter)
        share = one if accessor.get("normalized") else 1
        start, step = accessor.get("byteOffset", 0), stride or struct.calcsize(layout)
        rows = (struct.unpack_from(layout, data, start + k * step) for k in range(accessor["count"]))
        return [tuple(v / share for v in row) for row in rows] if share != 1 else list(rows)

    def material(self, number):
        """(the picture's number or None, the plain colour) of a material."""
        looks = self.scene["materials"][number].get("pbrMetallicRoughness", {}) if number is not None else {}
        texture = looks.get("baseColorTexture")
        picture = None
        if texture is not None:
            if texture.get("texCoord", 0) or texture.get("extensions"):
                raise ValueError("the picture is laid on the model in a way this tool does not read: use one plain UV map")
            picture = self.scene["textures"][texture["index"]].get("source")
        return picture, tuple(srgb(v) for v in looks.get("baseColorFactor", (1, 1, 1, 1))[:3])

    def picture(self, number):
        image = self.scene["images"][number]
        if "bufferView" not in image:
            raise ValueError("the picture is not inside the GLB")
        data = self.view(image["bufferView"])[0]
        if data[:8] != PNG_START:
            raise ValueError("the picture inside the GLB is not a PNG: export with PNG images")
        return data


def turned_by(node):
    """A node's own matrix, by columns as glTF has it."""
    if "matrix" in node:
        return node["matrix"]
    x, y, z, w = node.get("rotation", (0, 0, 0, 1))
    size, to = node.get("scale", (1, 1, 1)), node.get("translation", (0, 0, 0))
    rows = ((1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w)),
            (2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w)),
            (2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y)))
    return [rows[r][c] * size[c] if r < 3 else 0 for c in range(3) for r in range(4)] + [*to, 1]


def times(a, b):
    return [sum(a[k * 4 + r] * b[c * 4 + k] for k in range(4)) for c in range(4) for r in range(4)]


def moved(m, p):
    return tuple(m[r] * p[0] + m[4 + r] * p[1] + m[8 + r] * p[2] + m[12 + r] for r in range(3))


def normals_by(m):
    """How that matrix turns a normal: its cofactors, by rows. Also whether it is a mirror."""
    a = [[m[c * 4 + r] for c in range(3)] for r in range(3)]
    f = [[a[(r + 1) % 3][(c + 1) % 3] * a[(r + 2) % 3][(c + 2) % 3] - a[(r + 1) % 3][(c + 2) % 3] * a[(r + 2) % 3][(c + 1) % 3] for c in range(3)] for r in range(3)]
    mirror = sum(a[0][c] * f[0][c] for c in range(3)) < 0
    return [[-v if mirror else v for v in row] for row in f], mirror


def parts_of(glb):
    """The model's pieces as they stand: (material's number or None, triangles)."""
    scene, out = glb.scene, []
    nodes = scene.get("nodes", [])
    children = {c for n in nodes for c in n.get("children", [])}
    scenes = scene.get("scenes")
    first = scenes[scene.get("scene", 0)].get("nodes", []) if scenes else [k for k in range(len(nodes)) if k not in children]
    todo = [(k, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) for k in first]
    visited = 0
    while todo:
        number, above = todo.pop()
        visited += 1
        if visited > len(nodes):
            raise ValueError("the GLB's parts hang on each other in a ring")
        node = nodes[number]
        m = times(above, turned_by(node))
        todo += [(k, m) for k in node.get("children", [])]
        if "mesh" not in node:
            continue
        turn, mirror = normals_by(m)
        for piece in scene["meshes"][node["mesh"]]["primitives"]:
            if piece.get("mode", TRIANGLES) != TRIANGLES:
                continue    # lines and points
            has = piece["attributes"]
            places = [moved(m, p) for p in glb.values(has["POSITION"])]
            normals = [tuple(sum(row[k] * n[k] for k in range(3)) for row in turn) for n in glb.values(has["NORMAL"])] if "NORMAL" in has else [None] * len(places)
            textures = [(u, 1 - v) for u, v in glb.values(has["TEXCOORD_0"])] if "TEXCOORD_0" in has else [None] * len(places)
            order = [v[0] for v in glb.values(piece["indices"])] if "indices" in piece else range(len(places))
            corners = [(places[k], textures[k], normals[k]) for k in order]
            triangles = [tuple(corners[k:k + 3]) for k in range(0, len(corners) - 2, 3)]
            out.append((piece.get("material"), [t[::-1] for t in triangles] if mirror else triangles))
    return out


def read_glb(path):
    """(triangles, PNG) of a GLB."""
    with open(path, "rb") as f:
        glb = Glb(f.read())
    pieces = [(*glb.material(material), triangles) for material, triangles in parts_of(glb) if triangles]
    if not pieces:
        raise ValueError("the model has no faces")
    pictures = {picture for picture, _, _ in pieces}
    if len(pictures) > 1:
        raise ValueError("the model has %d materials with pictures of their own or none: bake them into one picture" % len(pictures))
    picture = pictures.pop()
    if picture is not None:
        if any(corner[1] is None for _, _, triangles in pieces for t in triangles for corner in t):
            raise ValueError("the model has faces without texture coordinates")
        return [t for _, _, triangles in pieces for t in triangles], glb.picture(picture)
    # plain colours: a row of squares, and every face in the middle of its colour's
    colours = sorted({colour for _, colour, _ in pieces})
    middle = {colour: ((k + 0.5) / len(colours), 0.5) for k, colour in enumerate(colours)}
    row = b"".join(bytes(colour) * COLOUR_SIDE for colour in colours)
    painted = [tuple((place, middle[colour], normal) for place, _, normal in t) for _, colour, triangles in pieces for t in triangles]
    return painted, png_of(COLOUR_SIDE * len(colours), COLOUR_SIDE, [row] * COLOUR_SIDE)


def read_model(path, picture=None):
    """(triangles, PNG) of a model file; picture: the PNG file on it, which an OBJ needs and a GLB has in it."""
    glb = os.path.splitext(path)[1].lower() == ".glb"
    if not glb and picture is None:
        raise ValueError("an OBJ needs its picture, a PNG")
    triangles, png = read_glb(path) if glb else (read_obj(path), None)
    if picture is not None:
        if any(corner[1] is None for t in triangles for corner in t):
            raise ValueError("the model has faces without texture coordinates")
        with open(picture, "rb") as f:
            png = f.read()
    return triangles, png
