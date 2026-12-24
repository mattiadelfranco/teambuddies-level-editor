"""The side of the map being made, in tiles: the game's 64, or more (a multiple of 8 up to 120) for the PC port's bigger
maps. A plan says it ("size"); set() makes it the size of what is built next. The game's own levels, which the style is
learnt from, are always 64."""
import os

SIZES = tuple(range(64, 121, 8))
N = 64              # tiles a side
M = 32              # the middle
K = 1.0             # how many of the game's maps fit in it: a bigger map has more things on it, not bigger ones


def set(n):         # noqa: A001
    """the size of the maps made from now on"""
    global N, M, K
    n = int(n)
    if n not in SIZES:
        raise ValueError(f"a map is {', '.join(map(str, SIZES[:-1]))} or {SIZES[-1]} tiles a side, not {n}")
    N, M, K = n, n // 2, n * n / 4096
    from . import shapes
    import tb_walls
    shapes.regrid()
    tb_walls.resize(n)


def most(count):
    """count things on a map of the game's size are this many on this one"""
    return round(count * K)
