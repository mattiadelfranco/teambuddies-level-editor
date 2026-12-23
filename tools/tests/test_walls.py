"""python3 -m unittest discover -s tools/tests - the lines round painted lava (tb_walls.burning_lines, with_lines)"""
import os
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), ".."))
import tb_walls as walls  # noqa: E402

N = walls.N


def ground(*rects, kind=4, under=0):
    """a zone map with lava in (column, row, width, depth) half-cells"""
    zm = bytearray([under]) * (N * N)
    for c, r, w, d in rects:
        for k in range(r, r + d):
            zm[k * N + c:k * N + c + w] = bytes([kind]) * w
    return bytes(zm)


def level():
    """(.CL2, PLD block 7) of a level with one cliff"""
    return walls.walls_build(ground((20, 20, 6, 6), kind=0x10), None, walls.heights_ram([0] * 65 * 65))[:2]


class LavaLinesTest(unittest.TestCase):
    def count(self, zm, disc=b""):
        return len(walls.burning_lines(zm, disc)[0])

    def test_a_pond_gets_one_line_on_its_border(self):
        for kind in walls.BURNS:
            shapes, outlines = walls.burning_lines(ground((40, 50, 10, 8), kind=kind))
            self.assertEqual((len(shapes), len(outlines)), (1, 1))
            self.assertEqual(outlines[0][0], 4)       # corners

    def test_other_ground_and_closed_lava_get_none(self):
        self.assertEqual(self.count(ground((40, 50, 10, 8), kind=5)), 0)
        self.assertEqual(self.count(ground((40, 50, 10, 8), kind=0x14)), 0)     # no-go: the game takes it for plain

    def test_a_river_across_the_map_gets_none_with_or_without_a_bridge(self):
        self.assertEqual(self.count(ground((60, 0, 8, N))), 0)
        self.assertEqual(self.count(ground((60, 0, 8, 62), (60, 66, 8, 62))), 0)
        self.assertEqual(self.count(ground((60, 20, 8, 88))), 1)                # one can walk round its ends

    def test_an_island_can_still_be_reached(self):
        self.assertEqual(self.count(ground((40, 40, 40, 6), (40, 74, 40, 6), (40, 40, 6, 40), (74, 40, 6, 40))), 0)

    def test_a_gap_left_by_the_brush_is_no_island(self):
        zm = bytearray(ground((40, 40, 20, 20)))
        for k in (50 * N + 50, 50 * N + 51, 51 * N + 50, 51 * N + 51):
            zm[k] = 0
        self.assertEqual(self.count(bytes(zm)), 1)

    def test_lands_joined_by_teleports_may_be_parted(self):
        zm = bytearray(ground((60, 0, 8, N), under=0x20))
        for r in range(N):
            zm[r * N + 68:(r + 1) * N] = b"\x40" * (N - 68)
        self.assertEqual(self.count(bytes(zm)), 2)

    def test_the_lava_of_the_game_stays_as_it_is_until_it_is_added_to(self):
        disc = ground((40, 50, 10, 8))
        self.assertEqual(self.count(disc, disc), 0)
        self.assertEqual(self.count(ground((40, 50, 10, 8), (80, 50, 10, 8)), disc), 1)
        self.assertEqual(self.count(ground((40, 50, 14, 8)), disc), 1)

    def test_lines_go_after_the_level_s_own_and_come_away_again(self):
        own = level()
        first, second = (walls.burning_lines(ground(*r)) for r in (((40, 50, 10, 8),), ((40, 50, 10, 8), (80, 90, 6, 6))))
        one = walls.with_lines(*own, first)
        shapes, outlines = walls._split(*one)
        self.assertEqual([s[3] for s in shapes], [0, 1])
        self.assertEqual((walls._cl2(shapes[:1]), walls._block7(outlines[:1])), own)
        two = walls.with_lines(*one, second, first)
        self.assertEqual(two, walls.with_lines(*own, second))
        self.assertEqual(walls.with_lines(*two, ([], []), second), own)

    def test_no_more_lines_than_a_shape_can_name(self):
        zm = ground(*((c, r, 2, 2) for c in range(1, 125, 6) for r in range(1, 125, 6)))
        lines = walls.burning_lines(zm)
        self.assertGreater(len(lines[0]), walls.LINES)
        full = walls.with_lines(*level(), lines)
        self.assertEqual(len(walls._split(*full)[0]), walls.LINES)
        self.assertEqual(walls.with_lines(*full, ([], []), lines), level())


if __name__ == "__main__":
    unittest.main()
