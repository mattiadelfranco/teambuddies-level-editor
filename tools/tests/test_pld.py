"""The PLD's point lists and the power-ups' timers, on files made up here: python3 -m unittest discover -s tools/tests"""
import os
import struct
import sys
import unittest

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_pld  # noqa: E402


def pld(**sections):
    """a PLD with these sections' bytes (s1=..., s16=...); the others are empty lists"""
    parts = [sections.get(f"s{i}", struct.pack("<I", 0)) for i in range(17)]
    offs, o = [], 68
    for p in parts:
        offs.append(o)
        o += len(p)
    return bytearray(struct.pack("<2I", 7, 9) + struct.pack("<17I", *offs) + b"".join(parts))


def records(*recs):
    return struct.pack("<I", len(recs)) + b"".join(recs)


def levels(maps, timers=(), items=(), zone_rows=2):
    """a LEVELS.BIN: maps [(timer count, first)], timers [(once, every, start, end, first item, items)]"""
    d = bytearray(struct.pack("<I", len(maps)))
    for count, first in maps:
        r = bytearray(0x80)
        struct.pack_into("<2I", r, tb_pld.LEVEL_TIMERS, count, first)
        d += r
    d += struct.pack("<2I", len(timers), len(items))
    for once, every, start, end, item, n in timers:
        d += struct.pack("<7I", once, every, start, end, 1, item, n)
    d += struct.pack(f"<{len(items)}I", *items)
    return bytes(d + struct.pack("<I", zone_rows) + bytes(range(40)) * zone_rows)


class PointsTest(unittest.TestCase):
    def setUp(self):
        self.s1 = records(struct.pack("<4H", 512, 77, 65024, 88), struct.pack("<4H", 1024, 5, 0, 6))
        self.s14 = records(struct.pack("<4H", 1, 2, 3, 4))
        self.d = pld(s1=self.s1, s14=self.s14)

    def test_same_lists_leave_the_file_alone(self):
        before = bytes(self.d)
        tb_pld.apply(self.d, {f"s{i}": tb_pld.points(self.d, i) for i in tb_pld.POINTS} | {"s16": []})
        self.assertEqual(bytes(self.d), before)

    def test_a_new_point_keeps_the_others_and_the_sections_after(self):
        tb_pld.apply(self.d, {"s1": [[512, 65024], [1024, 0], [-512, 256]]})
        self.assertEqual(tb_pld.points(self.d, 1), [[512, 65024], [1024, 0], [65024, 256]])
        self.assertEqual(tb_pld.section(self.d, 1)[4:20], self.s1[4:])   # with the leftovers in the unread fields
        self.assertEqual(tb_pld.section(self.d, 14), self.s14)
        self.assertEqual(tb_pld.offsets(self.d)[17], len(self.d) - 8)

    def test_limits(self):
        for edits in ({"s2": [[0, 0, 10]]}, {"s1": [[0, 0]] * 33}, {"s1": [[70000, 0]]}, {"s1": [[0, 0, 0]]},
                      {"s16": [{"loop": True, "pts": []}]}, {"s16": [{"loop": True, "pts": [[0, 0]]}] * 11}):
            with self.assertRaises(ValueError, msg=str(edits)):
                tb_pld.apply(self.d, edits)


class RoutesTest(unittest.TestCase):
    SQUARE = [[0, 0], [1024, 0], [1024, 1024], [0, 1024]]

    def routes(self, *recs):
        d = pld()
        tb_pld.apply(d, {"s16": list(recs)})
        self.assertEqual(tb_pld.routes(d), list(recs))
        return d

    def test_loop(self):
        for pts in (self.SQUARE, self.SQUARE[::-1]):   # the directions point outwards whichever way it is walked
            raw = tb_pld.section(self.routes({"loop": True, "pts": pts}), 16)
            self.assertEqual(struct.unpack_from("<3I", raw, 0), (1, 0, 4))
            for k, (x, z) in enumerate(pts):
                _, _, a, b, far = struct.unpack_from("<2H2hI", raw, 12 + k * 12)
                self.assertEqual((a, b, far), (2048 if x else -2048, 2048 if z else -2048, 1024))

    def test_open(self):
        raw = tb_pld.section(self.routes({"loop": False, "pts": self.SQUARE}), 16)
        self.assertEqual(struct.unpack_from("<I", raw, 4)[0], 1)
        self.assertEqual([struct.unpack_from("<I", raw, 12 + k * 12 + 8)[0] for k in range(4)],
                         [1024, 1024, 1024, tb_pld.NO_WAY])

    def test_one_point_and_a_route_that_stays(self):
        d = self.routes({"loop": True, "pts": [[5, 6]]}, {"loop": True, "pts": self.SQUARE})
        o = tb_pld.offsets(d)[16] + 8 + 12
        struct.pack_into("<h", d, o + 4, 123)   # a direction the editor would not write
        first = tb_pld.section(d, 16)[4:24]
        tb_pld.apply(d, {"s16": [{"loop": True, "pts": [[5, 6]]}, {"loop": False, "pts": self.SQUARE}]})
        self.assertEqual(tb_pld.section(d, 16)[4:24], first)


class TimersTest(unittest.TestCase):
    def setUp(self):
        self.lv = levels([(0, 0), (2, 0), (1, 2)],
                         [(0, 14, 10, 0, 0, 2), (1, 0, 5, 0, 2, 1), (0, 30, 0, 90, 3, 1)], [64, 65, 70, 83])
        self.row = {"once": False, "every": 20, "start": 3, "end": 60, "items": [66, 67, 68]}

    def test_read(self):
        self.assertEqual(tb_pld.timers(self.lv, 0), [])
        self.assertEqual(tb_pld.timers(self.lv, 1), [
            {"once": False, "every": 14, "start": 10, "end": 0, "items": [64, 65]},
            {"once": True, "every": 0, "start": 5, "end": 0, "items": [70]}])
        self.assertEqual(tb_pld.timers(self.lv, 9), [])

    def test_same_rows_leave_the_file_alone(self):
        self.assertEqual(tb_pld.set_timers(self.lv, 1, tb_pld.timers(self.lv, 1)), self.lv)

    def test_own_rows_go_to_the_end(self):
        d = tb_pld.set_timers(self.lv, 0, [self.row, self.row])
        self.assertEqual(tb_pld.timers(d, 0), [self.row, self.row])
        for m in (1, 2):
            self.assertEqual(tb_pld.timers(d, m), tb_pld.timers(self.lv, m))
        at = 4 + tb_pld.LEVEL_TIMERS
        self.assertEqual(d[:at] + d[at + 8:len(self.lv)], self.lv[:at] + self.lv[at + 8:])
        again = tb_pld.set_timers(d, 0, [dict(self.row, every=40), self.row])
        self.assertEqual((len(again), tb_pld.timers(again, 0)[0]["every"]), (len(d), 40))   # its rows are used again
        self.assertEqual(tb_pld.timers(tb_pld.set_timers(again, 0, []), 0), [])

    def test_checks(self):
        self.assertEqual(tb_pld.check_timer(dict(self.row, once=True, start=0))["start"], 1)
        for bad in ({"items": []}, {"items": [64] * 16}, {"end": 2}, {"every": -1}, {"items": [180]}):
            with self.assertRaises(ValueError, msg=str(bad)):
                tb_pld.check_timer(dict(self.row, **bad))


if __name__ == "__main__":
    unittest.main()
