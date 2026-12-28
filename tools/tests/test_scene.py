"""A level's own HD models (tb_scene.py): python3 -m unittest discover -s tools/tests (no disc needed)."""
import json
import os
import struct
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "tools"))
import hd_model_files  # noqa: E402
import tb_scene  # noqa: E402
import tb_tbmap  # noqa: E402

PNG = hd_model_files.png_of(4, 4, [bytes((200, 80, 40)) * 4] * 4)
# a pyramid two high on a base two wide
OBJ = b"""v -1 0 -1
v 1 0 -1
v 1 0 1
v -1 0 1
v 0 2 0
vt 0 0
vt 1 0
vt 0.5 1
f 2/1 1/2 5/3
f 3/1 2/2 5/3
f 4/1 3/2 5/3
f 1/1 4/2 5/3
"""


def glb(png=PNG):
    """one triangle with its picture, as Blender packs it"""
    places = struct.pack("<9f", 0, 0, 0, 1, 0, 0, 0, 1, 0)
    pictures = struct.pack("<6f", 0, 1, 1, 1, 0, 0)
    body = places + pictures + png
    body += bytes(-len(body) % 4)
    views, at = [], 0
    for part in (places, pictures, png):
        views.append({"buffer": 0, "byteOffset": at, "byteLength": len(part)})
        at += len(part)
    scene = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
             "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "material": 0}]}],
             "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}}}], "textures": [{"source": 0}],
             "images": [{"bufferView": 2, "mimeType": "image/png"}], "bufferViews": views,
             "accessors": [{"bufferView": 0, "componentType": 5126, "count": 3, "type": "VEC3"},
                           {"bufferView": 1, "componentType": 5126, "count": 3, "type": "VEC2"}]}
    text = json.dumps(scene).encode()
    text += b" " * (-len(text) % 4)
    whole = struct.pack("<I4s", len(text), b"JSON") + text + struct.pack("<I4s", len(body), b"BIN\0") + body
    return b"glTF" + struct.pack("<II", 2, 12 + len(whole)) + whole


class SceneTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name

    def files(self):
        hd = os.path.join(self.dir, "hd")
        return sorted(os.listdir(hd)) if os.path.isdir(hd) else []

    def test_a_model_from_an_obj_and_from_a_glb(self):
        made = tb_scene.add(self.dir, "My Tower!", {"obj": OBJ, "png": PNG}, 3)
        self.assertEqual((made["name"], made["triangles"], made["size"]), ("my-tower", 4, [3, 3, 3]))
        self.assertEqual(tb_scene.add(self.dir, "My tower", {"glb": glb()}, 1)["name"], "my-tower-2")
        self.assertEqual(tb_scene.about(tb_scene.model(self.dir, "my-tower")), {"triangles": 4, "size": [3, 3, 3]})
        self.assertEqual(set(tb_scene.level_scene(self.dir)["models"]), {"my-tower", "my-tower-2"})

    def test_a_file_that_is_no_model(self):
        for files in ({}, {"obj": OBJ}, {"glb": b"glTF"}, {"glb": b"glTF" + bytes(40)}, {"glb": glb(b"JPEG")},
                      {"obj": b"v 1 2", "png": PNG}, {"obj": OBJ, "png": b"no"}, {"obj": OBJ.replace(b"5/3", b"9/3"), "png": PNG}):
            with self.assertRaises(ValueError):
                tb_scene.add(self.dir, "x", files, 1)
        for height in (0, -1, 1000, float("nan")):
            with self.assertRaises(ValueError):
                tb_scene.add(self.dir, "x", {"glb": glb()}, height)
        self.assertEqual(self.files(), [])

    def test_saved_and_read_again(self):
        name = tb_scene.add(self.dir, "tree", {"glb": glb()}, 2)["name"]
        scene = {"models": [name], "instead_of": [{"object": "FRN_Tree", "model": name, "size": 1.4, "turn": 0}],
                 "placed": [{"model": name, "at": [41.50049, 3], "size": 1, "shadow": 1, "up": -0.5}]}
        tb_scene.save(self.dir, scene)
        with open(os.path.join(self.dir, "hd", "models.json"), encoding="utf-8") as f:
            self.assertEqual(json.load(f), {"instead_of": [{"object": "FRN_Tree", "model": "tree", "size": 1.4}],
                                            "placed": [{"at": [41.5, 3], "model": "tree", "up": -0.5, "shadow": 1}]})
        read = tb_scene.level_scene(self.dir)
        self.assertEqual((len(read["instead_of"]), len(read["placed"])), (1, 1))

    def test_what_the_port_would_not_take(self):
        tb_scene.add(self.dir, "tree", {"glb": glb()}, 2)
        good = {"model": "tree", "at": [1, 2]}
        for wrong in ({"model": "other"}, {"at": [1]}, {"at": [1, 121]}, {"at": [1, "2"]}, {"size": 0}, {"turn": 361}, {"up": float("nan")}, {"shadow": 2}, {"size": True}):
            with self.assertRaises(ValueError):
                tb_scene.save(self.dir, {"models": ["tree"], "placed": [{**good, **wrong}]})
        with self.assertRaises(ValueError):
            tb_scene.save(self.dir, {"models": ["tree"], "placed": [good] * (tb_scene.MAX_PLACED + 1)})
        for name in ("other", "../tree", "Tree", 3):
            with self.assertRaises(ValueError):
                tb_scene.save(self.dir, {"models": [name]})
        self.assertEqual(self.files(), ["tree.tbht"])
        for name in ("../x", "a/b", ""):
            with self.assertRaises(ValueError):
                tb_scene.model(self.dir, name)

    def test_a_model_taken_off_comes_back_with_undo(self):
        tb_scene.add(self.dir, "tree", {"glb": glb()}, 2)
        tb_scene.save(self.dir, {"models": ["tree"]})
        tb_scene.save(self.dir, {"models": []})
        self.assertEqual(self.files(), ["tree.tbht.out"])
        self.assertEqual((tb_scene.level_scene(self.dir)["models"], tb_scene.for_package(self.dir)), ({}, []))
        self.assertEqual(tb_scene.add(self.dir, "tree", {"glb": glb()}, 2)["name"], "tree-2")      # its name is not taken
        tb_scene.save(self.dir, {"models": ["tree", "tree-2"], "placed": [{"model": "tree", "at": [1, 1]}]})
        self.assertEqual(self.files(), ["models.json", "tree-2.tbht", "tree.tbht"])

    def test_a_level_without_models_gets_no_folder(self):
        tb_scene.save(self.dir, {"models": [], "instead_of": [], "placed": []})
        self.assertEqual(self.files(), [])

    def test_a_package_keeps_them(self):
        tb_scene.add(self.dir, "tree", {"glb": glb()}, 2)
        tb_scene.save(self.dir, {"models": ["tree"], "placed": [{"model": "tree", "at": [1, 1]}]})
        path, mods = os.path.join(self.dir, "x.tbmap"), os.path.join(self.dir, "mods")
        with zipfile.ZipFile(path, "w") as z:
            z.writestr("manifest.json", json.dumps({"format": 2, "id": "a.b", "base": 3}))
            for n in ("X.TIM", "TIM.BND", "MDL.BND", "X.PLD", "X.PND", "X.CL2", "X.PTH"):
                z.writestr("level/" + n, b"x")
            for arc, file in tb_scene.for_package(self.dir):
                z.write(file, arc)
            z.writestr("hd/../../evil.tbht", b"x")
            z.writestr("hd/notes.txt", b"x")
        with mock.patch.multiple(tb_tbmap, MODS=mods, CACHE=self.dir), mock.patch.object(tb_tbmap.tb_padart, "settle_folder"):
            tb_tbmap.import_(path)
        self.assertEqual(sorted(os.listdir(os.path.join(mods, "0515", "hd"))), ["models.json", "tree.tbht"])
        self.assertEqual(len(tb_scene.level_scene(os.path.join(mods, "0515"))["placed"]), 1)


if __name__ == "__main__":
    unittest.main()
