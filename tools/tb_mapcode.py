"""The code of a random map, as K7Q2-9MZD-4F0A: all the choices it was made with and its seed, so that whoever types it gets the same
map on another PC. It says which generator made it, whether a letter is wrong, and what the map has to come out like.

12 letters and digits (Crockford's base 32: no I, L, O or U, that are read as 1, 1, 0), 60 bits:
  generator 4 | world 3 | goal 2 | teams 4 | size 2 | crazy 3 | special 7 | seed 21 | map check 8 | typing check 6
"""
import re
import zlib
from collections import namedtuple

GENERATOR = 1        # raise it with every change to what tools/levelgen makes of a seed (tests/test_randommap.py notices): codes of
                     # another generator would give another map, and are refused
WORLDS = ("park", "farm", "desert", "woods", "snow", "jungle", "temple", "space")
GOALS = ("deathmatch", "domination", "capture", "bombball")
SIZES = (64, 96, 120)
SPECIAL = ("manual", "auto", "vehicles", "jumps", "powerups", "items", "bigpads")      # levelgen/extras.py KINDS: only ever added to
SEEDS = 1 << 21
LETTERS = "0123456789ABCDEFGHJKMNPQRSTVWXYZ"
READ_AS = str.maketrans("ILO", "110")
FIELDS = (4, 3, 2, 4, 2, 3, len(SPECIAL), 21)

# special: a frozenset of SPECIAL     crazy: a degree, 0 to 4 (levelgen/degrees.py)
Choices = namedtuple("Choices", "world goal teams size crazy special seed")


class Wrong(ValueError):
    """a code that cannot be used, in words"""


def _typing_check(bits):
    """a remainder that every wrong letter changes, and every two letters in each other's place"""
    return bits % 61


def encode(c, check):
    """the code of a map made with the choices c. check: a number of its own that the finished map has, 0 to 255"""
    values = (GENERATOR, WORLDS.index(c.world), GOALS.index(c.goal), c.teams, SIZES.index(c.size), c.crazy, sum(1 << i for i, k in enumerate(SPECIAL) if k in c.special), c.seed)
    bits = 0
    for v, wide in zip(values, FIELDS):
        if not 0 <= v < 1 << wide:
            raise ValueError(f"{v} does not fit in a map's code")
        bits = bits << wide | v
    bits = bits << 8 | check
    bits = bits << 6 | _typing_check(bits)
    s = "".join(LETTERS[bits >> 5 * i & 31] for i in reversed(range(12)))
    return "-".join(s[i:i + 4] for i in (0, 4, 8))


def is_code(text):
    """does a text look like a code, right or wrong, and not like a word to make a seed of? (random.js asks the same)"""
    return bool(re.fullmatch(r"\s*[0-9A-Za-z]{4}[- ]?[0-9A-Za-z]{4}[- ]?[0-9A-Za-z]{4}\s*", text) and re.search("[0-9]", text))


def decode(text):
    """(choices, check) of a code"""
    mistake = Wrong("This code has a mistake in it: check each letter.")
    s = re.sub(r"[\s-]", "", text).upper().translate(READ_AS)
    if len(s) != 12 or any(ch not in LETTERS for ch in s):
        raise mistake
    bits = 0
    for ch in s:
        bits = bits << 5 | LETTERS.index(ch)
    if _typing_check(bits >> 6) != bits & 63:
        raise mistake
    check, bits, values = bits >> 6 & 255, bits >> 14, []
    for wide in reversed(FIELDS):
        values.insert(0, bits & (1 << wide) - 1)
        bits >>= wide
    made_by, world, goal, teams, size, crazy, special, seed = values
    if made_by != GENERATOR:
        raise Wrong(f"This code is of {'a newer' if made_by > GENERATOR else 'an older'} version of the level editor: with this one it would give another map.")
    if size >= len(SIZES) or not 2 <= teams <= 12 or crazy > 4:
        raise mistake
    return Choices(WORLDS[world], GOALS[goal], teams, SIZES[size], crazy, frozenset(k for i, k in enumerate(SPECIAL) if special >> i & 1), seed), check


def seed_of(text):
    """the seed that a player's own word or number stands for"""
    word = " ".join(text.lower().split())
    return int(word) if word.isascii() and word.isdigit() and int(word) < SEEDS else zlib.crc32(word.encode("utf-8")) % SEEDS
