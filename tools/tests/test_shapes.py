"""A model built in the Weapon workshop as a drawing of the game's HD look (no disc needed)"""
import base64
import os
import struct
import sys
import unittest
import zlib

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



def png(w=8, h=4):
    part = lambda kind, d: struct.pack(">I", len(d)) + kind + d + struct.pack(">I", zlib.crc32(kind + d))
    return b"\x89PNG\r\n\x1a\n" + part(b"IHDR", struct.pack(">IIBBBBB", w, h, 8, 6, 0, 0, 0)) + part(b"tEXt", b"made\0here") + part(b"IDAT", zlib.compress((b"\0" + b"\x40" * 4 * w) * h)) + part(b"IEND", b"")


def sheeted(faces):      # a cube's, each with the whole picture on it
    return [[x for i, uv in enumerate(((0, 0), (1, 0), (1, 1), (0, 1))) for x in (*f[4][i * 6:i * 6 + 6], *uv)] for f in faces]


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

    def test_a_model_with_a_picture(self):
        d = tb_shapes.textured(sheeted(cube()), png(), 120, False)
        magic, version, flags, low, repeats, _, points, corners, size = struct.unpack_from("<4sHHBBHIII", d)
        self.assertEqual((magic, version, flags, low, repeats, points, corners), (b"TBHT", 1, 0, 120, 1, 24, 36))
        self.assertEqual([round(x, 2) for x in struct.unpack_from("<6f", d, 24)], [-51.2] * 3 + [102.4] * 3)      # the mesh's own measure
        self.assertNotIn(b"tEXt", d[-size:])
        at = [struct.unpack_from("<3H3bB2h", d, 48 + i * 14) for i in range(points)]
        self.assertEqual({p[7:] for p in at}, {(0, 0), (32767, 0), (32767, 32767), (0, 32767)})      # from the picture's top left
        for i in range(0, corners, 3):      # the faces go round the way they look
            a, b, c = (at[k] for k in struct.unpack_from("<3H", d, 48 + points * 14 + i * 2))
            u, v = ([q[k] - a[k] for k in range(3)] for q in (b, c))
            way = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]
            self.assertGreater(sum(x * y for x, y in zip(way, a[3:6])), 0)
        good = {"weapons": {"1": {"hd_textured": {"0563BC16": base64.b64encode(d).decode()}}}}
        tb_weapons.check(good)
        for bad in (d[:-1], b"X" + d[1:], d[:4] + b"\2" + d[5:]):
            with self.assertRaises(ValueError):
                tb_weapons.check({"weapons": {"1": {"hd_textured": {"0563BC16": base64.b64encode(bad).decode()}}}})

    def test_the_pictures_it_refuses(self):
        for faces, picture in (([], png()), (sheeted(cube(at=9.0)), png()), (sheeted(cube()), b"GIF89a" + bytes(40)), (sheeted(cube()), png(2000, 1)), ([[0, 0, 0, 0, 0, 1, 5, 0] * 3], png())):
            with self.assertRaises(ValueError):
                tb_shapes.textured(faces, picture)


if __name__ == "__main__":
    unittest.main()
