"""How far a random map goes from the game's own: five degrees, from maps the game could have had to anything goes. A
degree changes what there is, how much of it and the battle's own rules, never what makes a map playable (check.py)."""
from collections import namedtuple

import numpy as np

# layouts: how many of design.IDEAS are laid over one another     more: times the smaller hills, ponds, fields
# strange: turrets, vehicles and power-ups of any world, not only the usual ones     many: times as many of them
# toys: what crates build: "" the world's own, "set" another of the game's sets, "mix" a pile from each set, "any" anything
# paces: times the wait between crates, one of them for the whole battle: a rain of crates or very few
# buddies: the most a team has     black: seconds between the black crates that fall in the middle, 0 none
# worth: points of Domination's flag in the middle     like: how much it counts that the map looks like the game's own
# side, teams: the size and the teams of who leaves them to the degree
Crazy = namedtuple("Crazy", "layouts more strange many toys paces buddies black worth like side teams")
DEGREES = (
    Crazy(1, 1.0, False, 1, "", (1,), 4, 0, 1, 1.0, 64, 4),
    Crazy(1, 1.3, False, 1, "set", (1,), 4, 0, 1, .7, 64, 4),
    Crazy(2, 1.5, True, 2, "set", (.8,), 6, 0, 1, .4, 64, 6),
    Crazy(2, 1.8, True, 2, "mix", (.6, 3), 8, 120, 2, .2, 96, 8),
    Crazy(3, 2.2, True, 3, "any", (.4, 5), 12, 75, 3, 0, 120, 12),
)
MOST_BUDDIES = 72    # in the whole battle, as a map asks for them: a slower computer has to play it too. Who starts it can have more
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


def rules(rng, crazy, goal, teams, zones, sets, catalog):
    """what a plan says of the battle beyond the ground: only what is not as usual. zones: how many crate zones the map has"""
    out = {}
    if goal != "bombball":                                   # no crates fall there
        pace = max(float(rng.choice(crazy.paces)), min(1.0, zones / 18))      # never so short that the battle fills with them
        out = {"toys": toys(rng, crazy, sets, catalog), "pace": pace if pace != 1 else None, "black": crazy.black}
    if crazy.buddies > 4:
        out["buddies"] = min(crazy.buddies, MOST_BUDDIES // teams)
    if goal == "domination" and crazy.worth > 1:
        out["worth"] = crazy.worth
    return {k: v for k, v in out.items() if v}


def generator(seed):
    """chance of its own, so that what crates build does not change how the ground is drawn"""
    return np.random.default_rng([int(seed), 2])
