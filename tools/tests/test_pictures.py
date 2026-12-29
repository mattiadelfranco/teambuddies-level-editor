"""The ground pictures of a map's maker (tb_pictures.py): python3 -m unittest discover -s tools/tests (no disc needed: the
level here is made up, in the game's formats)."""
import io
import json
import os
import struct
import sys
import tempfile
import unittest
import unittest.mock
import zlib

from PIL import Image, PngImagePlugin

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_pictures as T  # noqa: E402
from test_padart import PADS, make_pld, make_pnd, make_tim  # noqa: E402

LINE = {"name": "My ice", "ground": "ice", "edges": "soft"}


def png(size=(200, 120), colour=(40, 90, 200), corner=None, **more):
    image = Image.new("RGBA" if len(colour) == 4 else "RGB", size, colour)
    if corner:
        image.paste(corner, (0, 0, size[0], size[1] // 4))
    out = io.BytesIO()
    image.save(out, "PNG", **more)
    return out.getvalue()


class PicturesTest(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.bind, self.dir = os.path.join(tmp.name, "bind"), os.path.join(tmp.name, "edit")
        pnd = make_pnd(())
        for i in range(64 * 64):                     # every square shows the one tile that the made-up atlas has
            struct.pack_into("<HB", pnd, T.tb_padart.tiles_offset(pnd) + i * T.tb_padart.REC, 0, 0)
        for folder in (os.path.join(self.bind, "0518"), self.dir):
            os.makedirs(folder)
            for name, data in (("X.TIM", make_tim([[[1] * 64] * 64])), ("X.PND", bytes(pnd)), ("X.PLD", make_pld(PADS))):
                with open(os.path.join(folder, name), "wb") as f:
                    f.write(data)

    def add(self, data=None, line=LINE, **more):
        name = T.add(self.dir, self.bind, "0518", data or png(), line, **more)
        return next(p for p in T.of_level(self.dir) if p["id"] == name)

    def tim(self):
        return T._read(os.path.join(self.dir, "X.TIM"))

    def test_the_hash_is_the_port_s(self):
        dots = [[(x * 3 + y * 5 + (x * y >> 4)) & 15 for x in range(64)] for y in range(64)]
        self.assertEqual(T.hash_of(dots, [(i * 2113 + 77) & 0x7FFF for i in range(16)]), "154dcf6759f68c9f")      # texpack::hash() says so

    def test_a_picture_is_in_its_three_places(self):
        made = self.add(png(corner=(250, 250, 0)))
        self.assertEqual(T.of_level(self.dir), [made])
        tim = self.tim()
        self.assertEqual(T.hash_of(T._lines(tim, made["cell"]), T._colours(tim, made["colours"])), made["id"])
        image = Image.open(io.BytesIO(T.image(self.dir, made["id"])))
        self.assertEqual((image.size, image.mode), ((120, 120), "RGB"))
        self.assertEqual((image.getpixel((5, 5)), image.getpixel((5, 115))), ((40, 90, 200), (250, 250, 0)))      # it lies as a cell: upside down
        self.assertEqual(T._lines(tim, 0), [[1] * 64] * 64)      # the game's own cell and rows are as they were
        self.assertEqual(made["colours"], 8)

    def test_two_plain_pictures_of_the_same_colour_are_two(self):
        one, two = self.add(png((64, 64))), self.add(png((128, 128)))
        self.assertNotEqual((one["id"], one["cell"], one["colours"]), (two["id"], two["cell"], two["colours"]))
        with self.assertRaisesRegex(ValueError, "already on the map, as “My ice”"):
            self.add(png((64, 64)))
        for colour in ((0, 0, 0), (0, 0, 9), (255, 255, 255)):
            made = self.add(png((64, 64), colour))
            self.assertIn(made, T.of_level(self.dir))
            self.assertNotIn(0, T._colours(self.tim(), made["colours"]))      # no dot of it is see-through

    def test_only_its_dots_are_kept(self):
        note = PngImagePlugin.PngInfo()
        note.add_text("Comment", "secret")
        kept = T.image(self.dir, self.add(png(pnginfo=note) + b"secret")["id"])
        self.assertNotIn(b"secret", kept)
        kinds, at = [], 8
        while at < len(kept):
            size, kind = struct.unpack_from(">I4s", kept, at)
            kinds.append(kind)
            at += 12 + size
        self.assertEqual(set(kinds), {b"IHDR", b"IDAT", b"IEND"})

    def test_what_is_see_through_gets_the_picture_s_colour(self):
        data = Image.new("RGBA", (64, 64), (0, 0, 0, 0))
        data.paste((200, 0, 0, 255), (0, 0, 32, 64))
        out = io.BytesIO()
        data.save(out, "PNG")
        image = Image.open(io.BytesIO(T.image(self.dir, self.add(out.getvalue())["id"])))
        red, green, blue = image.getpixel((60, 10))
        self.assertTrue(abs(red - 200) <= 1 and green == blue == 0)

    def test_small_and_large_ones(self):
        for given, kept in (((16, 16), 64), ((40, 40), 80), ((2048, 1000), 512)):
            self.assertEqual(Image.open(io.BytesIO(T.image(self.dir, self.add(png(given))["id"]))).size, (kept, kept))

    def test_files_that_are_no_picture(self):
        before = self.tim()
        huge = bytearray(png())
        huge[16:24] = struct.pack(">II", 60000, 60000)
        huge[29:33] = struct.pack(">I", zlib.crc32(huge[12:29]))
        for data in (b"no", b"\x89PNG\r\n\x1a\n", png()[:60], b"GIF89a" + bytes(60), bytes(huge), png((2049, 10))):
            with self.assertRaises(ValueError):
                self.add(data)
        self.assertEqual((self.tim(), sorted(os.listdir(self.dir))), (before, ["X.PLD", "X.PND", "X.TIM"]))

    def test_the_game_s_tiles_keep_their_places(self):
        before = self.tim()
        with open(os.path.join(self.dir, T.IMPORTS), "w") as f:
            json.dump({"2": 5, "6": 7}, f)
        for i in range(5):
            self.add(png(colour=(9 * i, 200, 30)))
        made = T.of_level(self.dir)
        after = self.tim()
        columns = T.tb_padart._tim(after)[3]
        self.assertEqual((T.tb_padart._tim(before)[3], columns), (4, 6))
        self.assertEqual({(m["cell"] // columns, m["cell"] % columns) for m in made}, {(0, 4), (1, 4), (2, 4), (3, 4), (0, 5)})
        for row in range(4):
            for column in range(4):
                self.assertEqual(T._lines(after, row * columns + column), T._lines(before, row * 4 + column))
        self.assertEqual(json.loads(T._read(os.path.join(self.dir, T.IMPORTS))), {"2": 5, "8": 7})
        pnd = T._read(os.path.join(self.dir, "X.PND"))
        self.assertFalse({m["cell"] for m in made} & set(T.tb_padart._free_cells(after, pnd)))      # they are not taken for the pads' picture
        with unittest.mock.patch.object(T, "MOST_COLUMNS", 6):
            for i in range(3):
                self.add(png(colour=(200, 9 * i, 30)))
            with self.assertRaisesRegex(ValueError, "no room"):
                self.add(png(colour=(200, 99, 30)))

    def test_another_image_in_its_place(self):
        was, other = self.add(), self.add(png(colour=(9, 9, 200)))
        now = self.add(png(colour=(200, 9, 9)), {**LINE, "name": "Red"}, instead_of=was["id"])
        self.assertEqual((now["cell"], now["colours"]), (was["cell"], was["colours"]))
        self.assertEqual(T.of_level(self.dir), [now, other])
        self.assertEqual(sorted(os.listdir(os.path.join(self.dir, "textures"))), sorted([now["id"] + ".png", other["id"] + ".png"]))

    def test_changed_and_removed(self):
        made = self.add()
        self.assertEqual(T.change(self.dir, made["id"], {"ground": "lava"}), {**LINE, "ground": "lava"})
        T.remove(self.dir, made["id"])
        self.assertEqual((T.of_level(self.dir), os.listdir(os.path.join(self.dir, "textures"))), ([], []))
        self.assertNotIn(T.KEY, json.loads(T._read(os.path.join(self.dir, "tbmap.json"))))
        for name in (made["id"], "../X", None):
            for ask in (lambda n: T.remove(self.dir, n), lambda n: T.change(self.dir, n, {}), lambda n: T.image(self.dir, n)):
                with self.assertRaises((ValueError, OSError)):
                    ask(name)
        self.assertEqual(self.add(png(colour=(7, 7, 7)))["colours"], made["colours"])      # its colours' place is used again

    def test_not_removed_while_the_saved_map_shows_it(self):
        made, path = self.add(), os.path.join(self.dir, "X.PND")
        pnd, tim = bytearray(T._read(path)), self.tim()
        columns = T.tb_padart._tim(tim)[3]
        at = T.tb_padart.tiles_offset(pnd) + 1000 * T.tb_padart.REC
        for corner in range(4):
            struct.pack_into("<HB", pnd, at + corner * 4, made["cell"] % columns * 64 + corner % 2 * 63, made["cell"] // columns * 64 + corner // 2 * 63)
        T._replace(path, bytes(pnd))
        with self.assertRaisesRegex(ValueError, "save the level"):
            T.remove(self.dir, made["id"])
        self.assertEqual((T.of_level(self.dir), self.tim()), ([made], tim))

    def test_a_package_of_somebody_else(self):
        made = self.add()
        lines = {made["id"]: {"name": "<b>\n" + "x" * 99, "ground": "space", "edges": 3}, "../../x": LINE, "0" * 16: LINE, "y": 1}
        T._save_lines(self.dir, lines)
        (read,) = T.of_level(self.dir)
        self.assertEqual((read["name"], read["ground"], read["edges"]), ("<b> " + "x" * 36, "plain", "straight"))
        self.assertEqual(list(T.of_manifest(self.dir)), [made["id"]])
        for wrong in ([], 3, None):
            T._save_lines(self.dir, wrong or [0])
            self.assertEqual(T.of_level(self.dir), [])

    def test_as_many_dots_as_the_port_takes(self):
        self.add(png((512, 512)))
        with open(os.path.join(self.dir, "loading.png"), "wb") as f:
            f.write(png((2048, 2048))[:24])
        with unittest.mock.patch.object(T, "MAX_PIXELS", 2048 * 2048 + 512 * 512 + 100):
            with self.assertRaisesRegex(ValueError, "no room for another texture"):
                self.add(png((512, 512), (1, 1, 1)))


if __name__ == "__main__":
    unittest.main()
