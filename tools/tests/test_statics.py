"""STATICS.BIN and TOYS.BIN, made up here (no disc needed): python3 -m unittest discover -s tools/tests"""
import os
import struct
import sys
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__)))))
import tb_statics as st  # noqa: E402

TOYS = [(1, 7), (0, 2), (2, 90), (1, 2)]   # (class, index in it)


def toys_bin():
    return struct.pack("<I", len(TOYS)) + b"".join(struct.pack("<2iI", c, i, 0) for c, i in TOYS)


def statics_bin(records):
    """records: (name, flags, hp, chance, drops)"""
    recs, pairs = b"", []
    for name, flags, hp, chance, drops in records:
        recs += name.encode().ljust(32, b"\0") + struct.pack("<8I", flags, hp, 0, len(drops), len(pairs), chance, 0, 0)
        pairs += drops
    return struct.pack("<3I", 1, len(records), len(pairs)) + recs + b"".join(struct.pack("<2I", *p) for p in pairs)


class StaticsTest(unittest.TestCase):
    def setUp(self):
        self.statics = st.parse_statics(statics_bin([
            ("Turret", 0, 100, 4096, [(0, 1)]),
            ("Tree", 8, 40, 2048, [(1, 3), (0, 1)]),
            ("Bare", 0x20, 5, 4096, []),
            ("Out", 0, 5, 4096, [(2, 1)]),
            ("Unknown toy", 0, 5, 4096, [(99, 1)]),
        ]))
        self.toys = st.parse_toys(toys_bin())

    def test_records(self):
        self.assertEqual(self.statics[1], {"name": "Tree", "hp": 40, "flags": 8, "chance": 2048,
                                           "drops": [[1, 3], [0, 1]]})
        self.assertEqual(self.statics[2]["drops"], [])

    def test_the_first_drop_is_read_as_a_vehicle(self):
        # the tree's first drop is a power-up with index 2: the game places vehicle 2. Nothing for a record without
        # drops, or whose index is no vehicle
        self.assertEqual(st.placed_vehicles(self.statics, self.toys), {0: 7, 1: 2})

    def test_vehicle_names_come_from_the_vehicles(self):
        self.assertEqual(st.vehicle_toys(self.toys), {7: 0, 2: 3})


if __name__ == "__main__":
    unittest.main()
