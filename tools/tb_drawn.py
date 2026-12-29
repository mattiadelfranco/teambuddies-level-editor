"""tb_drawn.py - the ground's pictures of a level made without a disc: small drawings of the PC port's own, one for each of the
game's pictures, that say which picture they stand for. The HD look knows them by that and paints them as on the game's maps.

Such a drawing is a cell of the level's atlas (64 x 64, 16 colours) like any other. In its two upper rows of dots are two numbers of
64 bits, a dot for each bit: every dot there has one of two colours, BITS (the port's shared/ground/tile_drawing.cpp).
"""
import os

HERE = os.path.dirname(os.path.abspath(__file__))
ROW = 32                                                # bytes of a cell's row, two dots each, the left one in the low half
CELL = 64 * ROW
OF_GROUND, OF_PADS = ((1, 5), (2, 6)), ((4, 3), (4, 3))   # the colours of a 0 and of a 1, in the left half of the row and in the right one
WIDE_PADS = os.path.join(HERE, "wide_pads.bin")         # made by tools/hd/build.sh


def number_in(row, bits):
    """the number that a row of dots (32 bytes) is; None: it is no number"""
    number = 0
    for across in range(64):
        dot = row[across // 2] >> across % 2 * 4 & 15
        zero, one = bits[across // 32]
        if dot not in (zero, one):
            return None
        number |= (dot == one) << across
    return number


def is_drawing(rows):
    """rows: a cell's, from the first one"""
    return any(number_in(rows[0], bits) and number_in(rows[1], bits) is not None for bits in (OF_GROUND, OF_PADS))


def is_drawn(cells):
    """of a level's atlas (cells: the rows of each): most of what is in it are such drawings"""
    filled = [rows for rows in cells if any(any(row) for row in rows)]
    return sum(map(is_drawing, filled)) * 2 > len(filled)


def wide_pads():
    """[lamps off, lit]: the three cells of the picture of a pad of 3 x 3 crates, a corner, a side and the middle, 64 rows each"""
    with open(WIDE_PADS, "rb") as f:
        dots = f.read()
    cells = [[dots[at + y * ROW:at + (y + 1) * ROW] for y in range(64)] for at in range(0, 6 * CELL, CELL)]
    return [cells[:3], cells[3:]]
