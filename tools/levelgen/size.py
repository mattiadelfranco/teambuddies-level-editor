"""The side of the map being made, in tiles: the game's 64, or TB_MAP_SIZE (a multiple of 8 up to 120) for the PC
port's bigger maps. The game's own levels, which the style is learnt from, are always 64."""
import os

N = int(os.environ.get("TB_MAP_SIZE", "64"))
M = N // 2          # the middle
