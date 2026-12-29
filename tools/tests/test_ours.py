"""The files that the PC port gives where there is no disc: under the names that the editor's tools ask for, and the ground's drawings"""
import os, struct, sys, tempfile, unittest
from unittest import mock

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_drawn  # noqa: E402
import tb_ours  # noqa: E402
from tb_statics import readable  # noqa: E402


def bind(parts):
    at, heads, data = 8 + 40 * len(parts), b"", b""
    for name, blob in parts:
        heads += name.encode().ljust(32, b"\0") + struct.pack("<2I", at + len(data), len(blob))
        data += blob
    return b"BIND" + struct.pack("<I", len(parts)) + heads + data


class Unpacked(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        files, toys, battles, self.out = (os.path.join(folder.name, n) for n in ("files", "toys", "battles.txt", "out"))
        os.mkdir(files), os.mkdir(toys)
        for path, blob in ((files + "/0953.bin", bind([("TOYS.BIN", b"t"), ("", b""), ("MAP_7.BIN", b"m"), ("TOYS_BT_41.BIN", b"s")])),
                           (files + "/0955.bin", bind([("LEVELS.BIN", b"l"), ("SHOTS.BIN", b"p"), ("UNITS.BIN", b"b")])),
                           (toys + "/names.txt", b"BIKE\nMOTORBIKE\n"), (battles, b"TBBATTLES 1\n# maps\n\n0 0/4/0 1/2/1\n1 5/3/2\n")):
            with open(path, "wb") as f:
                f.write(blob)
        with mock.patch.multiple(tb_ours, FILES=files, TOYS=toys, BATTLES=battles):
            tb_ours.unpack(self.out)

    def read(self, name):
        with open(os.path.join(self.out, name), "rb") as f:
            return f.read()

    def test_the_parts_have_the_names_of_the_discs(self):
        for name, blob in (("TOYS", b"t"), ("7_CRATECONTENTS", b"m"), ("0_BT_PARK_AREA", b"s"), ("PROJECTILES", b"p"), ("BUDDIES", b"b")):
            self.assertEqual(self.read(f"bind/0953/{name}.BIN"), blob)
        self.assertEqual(self.read("bind/0955/LEVELS.BIN"), b"l")

    def test_the_battles_of_each_map(self):
        d = self.read("raw/0003.bin")
        for mission, expected in ((0, [(4, 0, 0), (2, 1, 1)]), (1, [(3, 5, 2)])):
            count, first = struct.unpack_from("<2H", d, 4 + mission * 4)
            self.assertEqual([tuple(d[(first + k) * 4:(first + k) * 4 + 3]) for k in range(count)], expected)

    def test_the_names_of_the_toys_come_after_a_title(self):
        self.assertEqual(self.read("raw/0015.bin").splitlines()[1:], [b"BIKE", b"MOTORBIKE"])


class Names(unittest.TestCase):
    def test_names_in_capitals_are_made_readable(self):
        for name, shown in (("TINY_TREE", "Tiny Tree"), ("TURRET_CANNON__AUTO_", "Turret Cannon (Auto)"), ("TURRETICE_AUTO_", "Turret Ice (Auto)"),
                            ("THAT_S_RUBBISH_CHICKEN", "That's Rubbish Chicken"), ("T", "T"), ("Pig_Tree One", "Pig_Tree One")):
            self.assertEqual(readable(name), shown)


class Drawings(unittest.TestCase):
    @staticmethod
    def row(number, bits):
        dots = [bits[x // 32][number >> x & 1] for x in range(64)]
        return bytes(dots[x] | dots[x + 1] << 4 for x in range(0, 64, 2))

    def test_a_drawing_is_known_by_its_two_upper_rows(self):
        number = 0x0123456789ABCDEF
        for bits in (tb_drawn.OF_GROUND, tb_drawn.OF_PADS):
            row = self.row(number, bits)
            self.assertEqual(tb_drawn.number_in(row, bits), number)
            self.assertTrue(tb_drawn.is_drawing([row, row]))
        self.assertFalse(tb_drawn.is_drawing([row, bytes(32)]))

    def test_an_atlas_is_drawn_when_most_of_its_cells_are(self):
        row = self.row(5, tb_drawn.OF_GROUND)
        drawing, other, empty = [row, row], [b"\x77" * 32] * 2, [bytes(32)] * 2
        self.assertTrue(tb_drawn.is_drawn([drawing, drawing, other, empty, empty]))
        self.assertFalse(tb_drawn.is_drawn([drawing, other, empty]))


if __name__ == "__main__":
    unittest.main()
