"""A model built in the Weapon workshop as a drawing of the game's HD look (no disc needed)"""
import base64
import os
import struct
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_shapes  # noqa: E402
import tb_weapons  # noqa: E402


def cube(side=0.1, color="FF0000", at=0.0):
    out = []
    for k in range(3):
        for s in (-1, 1):
            n = [s if i == k else 0 for i in range(3)]
            v = []
            for a, b in ((-1, -1), (-1, 1), (1, 1), (1, -1)):
                p = [0, 0, 0]
                p[k], p[(k + 1) % 3], p[(k + 2) % 3] = s * side, a * side, b * side
                v += [p[0] + at, p[1], p[2], *n]
            out.append([color, 0, 158, 1, v])
    return out


class ShapesTest(unittest.TestCase):
    def test_a_drawing_the_set_takes(self):
        d = tb_shapes.record(0x0563BC16, cube() + cube(color="00FF00", at=0.3))
        self.assertEqual((struct.unpack_from("<I", d)[0], struct.unpack_from("<H", d, 12)[0]), (0x0563BC16, 2))      # the mesh, the looks
        tb_weapons.check({"weapons": {"1": {"hd_models": {"0563BC16": base64.b64encode(d).decode()}}}})

    def test_what_it_refuses(self):
        for bad in ([], cube(color="red"), cube(at=9.0), cube(at=float("nan")), [["FF0000", 0, 158, 1, [0] * 12]]):
            with self.assertRaises(ValueError):
                tb_shapes.record(1, bad)
        with self.assertRaisesRegex(ValueError, "bytes"):
            tb_shapes.record(1, cube() * 700)


if __name__ == "__main__":
    unittest.main()
