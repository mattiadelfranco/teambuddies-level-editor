"""How far a random map goes from the game's own: five degrees, from maps the game could have had to anything goes. A
degree changes what there is and how much of it, never what makes a map playable (check.py)."""
from collections import namedtuple

import numpy as np

# layouts: how many of design.IDEAS are laid over one another     more: times the smaller hills, ponds, fields
# strange: turrets, vehicles and power-ups of any world, not only the usual ones     many: times as many of them
# toys: what crates build: "" the world's own, "set" another of the game's sets, "mix" a pile from each set, "any" anything
# pace: times the wait between crates     like: how much it counts that the map looks like the game's own
Crazy = namedtuple("Crazy", "layouts more strange many toys pace like")
DEGREES = (
    Crazy(1, 1.0, False, 1, "", 1.0, 1.0),
    Crazy(1, 1.3, False, 1, "set", 1.0, .7),
    Crazy(2, 1.5, True, 2, "set", .8, .4),
    Crazy(2, 1.8, True, 2, "mix", .6, .2),
    Crazy(3, 2.2, True, 3, "any", .4, 0),
)
PILES = ("weapon", "weapon", "buddy", "weapon", "buddy", "vehicle")      # what each of a pad's six piles builds in the game's own sets


def toys(rng, crazy, sets, catalog):
    """the map's own six piles, [crates of a kind, blue ones]; None: the world's"""
    if not crazy.toys:
        return None
    if crazy.toys == "set":
        return [list(p) for p in sets[rng.integers(len(sets))]["pairs"]]
    if crazy.toys == "mix":
        return [list(sets[rng.integers(len(sets))]["pairs"][i]) for i in range(len(PILES))]
    out = []
    for kind in PILES:                                       # a team always gets Buddies, or it could not come back
        able = [t for t, v in enumerate(catalog) if v["group"] == kind]
        out.append([int(t) for t in rng.choice(able, 2, replace=False)])
    return out


def pace(crazy, zones):
    """times the wait between crates on a map with so many zones: never so short that the battle fills with them"""
    return max(crazy.pace, min(1.0, zones / 18))


def generator(seed):
    """chance of its own, so that what crates build does not change how the ground is drawn"""
    return np.random.default_rng([int(seed), 2])
