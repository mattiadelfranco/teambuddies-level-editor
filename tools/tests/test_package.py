"""What the editor takes from a .tbmap that comes from anyone: python3 -m unittest discover -s tools/tests (no disc needed)."""
import json
import os
import sys
import tempfile
import unittest
import zipfile
from unittest import mock

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))), "tools"))
import tb_tbmap  # noqa: E402

LEVEL = ("X.TIM", "TIM.BND", "MDL.BND", "X.PLD", "X.PND", "X.CL2", "X.PTH")


class PackageTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.dir = tmp.name
        self.mods = os.path.join(self.dir, "mods")
        for p in (mock.patch.multiple(tb_tbmap, MODS=self.mods, CACHE=self.dir),
                  mock.patch.object(tb_tbmap.tb_padart, "settle_folder")):
            p.start()
            self.addCleanup(p.stop)

    def package(self, files=None, manifest=None):
        path = os.path.join(self.dir, "x.tbmap")
        with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
            z.writestr("manifest.json", json.dumps({"format": 1, "id": "a.b", "base": 3} if manifest is None else manifest))
            for n, b in (files if files is not None else {"level/" + n: b"x" for n in LEVEL}).items():
                z.writestr(n, b)
        return path

    def refused(self, path):
        with self.assertRaises(ValueError):
            tb_tbmap.import_(path)
        self.assertFalse(os.path.exists(self.mods))   # nothing was written

    def test_a_level_is_taken(self):
        self.assertEqual(tb_tbmap.import_(self.package())["entry"], "0515")
        self.assertEqual(tb_tbmap.package_id(self.package()), "a.b")
        self.assertEqual(set(os.listdir(os.path.join(self.mods, "0515"))), {*LEVEL, "tbmap.json"})

    def test_the_graphics_it_is_made_for(self):
        for n, (said, kept) in enumerate((({}, "sd"), ({"graphics": "hd"}, "hd"), ({"graphics": "4k"}, "sd"), ({"graphics": ["hd"]}, "sd"))):
            tb_tbmap.import_(self.package(manifest={"format": 1, "id": f"a.b{n}", "base": 3 + n, **said}))
            self.assertEqual(tb_tbmap.graphics(tb_tbmap.saved_manifest(515 + n)), kept)
        tb_tbmap._made({}, "0515", "")                # a new map: the page asks
        self.assertTrue(tb_tbmap.saved_manifest("0515")["new"])
        with self.assertRaises(ValueError):
            tb_tbmap.settings("0515", {"graphics": "4k"})
        with mock.patch.object(tb_tbmap, "edit_folder", lambda e: os.path.join(self.mods, e)):
            tb_tbmap.settings("0515", {"graphics": "hd"})
        self.assertEqual(tb_tbmap.graphics(tb_tbmap.saved_manifest("0515")), "hd")
        self.assertNotIn("new", tb_tbmap.saved_manifest("0515"))

    def test_only_an_empty_map_just_made_changes_its_size(self):
        tb_tbmap.import_(self.package())
        for n in (120, 65, "72", 128):
            with self.assertRaises(ValueError):
                tb_tbmap.resize_empty("0515", n)
        tb_tbmap._made({}, "0515", "", empty=True)
        self.assertTrue(tb_tbmap.saved_manifest("0515")["empty"])
        with mock.patch.object(tb_tbmap, "edit_folder", lambda e: os.path.join(self.mods, e)):
            tb_tbmap.settings("0515", {"graphics": "sd"})
        self.assertNotIn("empty", tb_tbmap.saved_manifest("0515"))

    def test_a_small_file_that_unpacks_to_a_lot(self):
        level = {"level/" + n: b"x" for n in LEVEL}
        path = self.package({**level, "music.mp3": bytes(33 << 20)})
        self.assertLess(os.path.getsize(path), 1 << 20)
        self.refused(path)
        self.assertEqual(tb_tbmap.package_id(path), "")
        self.refused(self.package({**level, **{f"units/ST{i}.BIN": bytes(22 << 20) for i in range(3)}}))
        self.refused(self.package({**level, **{f"n{i}": b"" for i in range(4100)}}))
        self.refused(self.package({**level, "level/X.PND": bytes(9 << 20)}))

    def test_files_that_are_not_a_level(self):
        level = {"level/" + n: b"x" for n in LEVEL}
        self.refused(self.package({**level, "level/run.py": b"x"}))
        self.refused(self.package({**level, "level/..": b"x"}))
        self.refused(self.package({"level/X.PND": b"x"}))
        self.refused(self.package({"level.bind": b"BIND\xff\xff\xff\xff" + bytes(300)}))

    def test_a_manifest_of_another_kind(self):
        self.refused(self.package(manifest=[1]))
        self.assertEqual(tb_tbmap.package_id(self.package(manifest=[1])), "")


if __name__ == "__main__":
    unittest.main()
