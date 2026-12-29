"""The automatic designer: writes plans (docs/LEVELGEN.md) the way the game's battle maps are laid out.

Its rules are the ones measured on the 45 levels: the map is the same after a half turn, the bases are level and equally
far from their enemies and from the crates, one crate zone is contested in the middle, the hills close the border.
"""
import numpy as np

from .degrees import DEGREES
from .exact import atan2, cos, hypot, sin
from .objectives import MOST_TEAMS

SMALL_MOST = 6       # teams that the layouts of the game's size have places for; for more the bases go all around
ROOM_FOR = {64: 8, 96: 12, 120: 12}      # teams a map of each size has room for, their bases far enough from one another


def most_teams(goal, side=64):
    """the most teams a random map can have"""
    return min(MOST_TEAMS[goal], ROOM_FOR[side])


IDEAS = {}


def idea(f):
    IDEAS[f.__name__] = f
    return f


@idea
def fortress(rng):
    """one stronghold in the middle, bases in the corners"""
    s = int(rng.integers(18, 27))
    out = [dict(kind="plateau", shape=str(rng.choice(["round", "square", "blob"], p=[.45, .15, .4])), at=[32, 32], size=[s, s])]
    if rng.random() < .6:
        out.append(dict(kind=str(rng.choice(["water", "patch"])), shape="round", at=[32, 32], size=[s - 10, s - 10]))
    return out, "corners"


@idea
def moat(rng):
    """a ring of water or hills with ways in"""
    s, w = int(rng.integers(26, 33)), int(rng.integers(4, 7))
    a = [[32, 32 - s / 2, 4], [32, 32 + s / 2, 4], [32 - s / 2, 32, 4], [32 + s / 2, 32, 4]]
    kind = str(rng.choice(["water", "hill", "plateau"]))
    return [dict(kind=kind, shape="ring", at=[32, 32], size=[s, s], hole=s - 2 * w, gaps=a if kind == "hill" else a[:2])], "corners"


@idea
def islands(rng):
    """four large features between the bases"""
    d, s = int(rng.integers(11, 15)), int(rng.integers(10, 15))
    kinds = [str(k) for k in rng.choice(["plateau", "water", "hill", "patch"], 2, replace=False)]
    shapes = [str(k) for k in rng.choice(["round", "square", "blob"], 2)]
    slant = rng.random() < .5
    p = [[32 - d, 32 - d], [32 + d, 32 - d]] if slant else [[32, 32 - d - 3], [32 + d + 3, 32]]
    return [dict(kind=k, shape=h, at=q, size=[s, s]) for k, h, q in zip(kinds, shapes, p)], "sides" if slant else "corners"


@idea
def river(rng):
    """a river across, with the teams on both banks"""
    b = int(rng.integers(6, 14)) * int(rng.choice([-1, 1]))
    w = int(rng.integers(3, 5))
    x = int(rng.integers(8, 14))
    return [dict(kind="water", shape="way", width=w, points=[[0, 32 + b], [x, 32 + b], [32 - 5, 32], [32, 32]]),
            dict(kind=str(rng.choice(["plateau", "hill"])), shape="blob", at=[32 + 14, 32 - b * .8], size=[11, 8])], "banks"


@idea
def terraces(rng):
    """the outside higher than the bowl in the middle"""
    s = int(rng.integers(34, 42))
    out = [dict(kind="plateau", shape="ring", at=[32, 32], size=[74, 74], hole=s)]
    out.append(dict(kind=str(rng.choice(["water", "hill", "patch"])), shape="blob", at=[32, 32 - s * .22], size=[13, 7]))
    return out, "corners"


@idea
def lanes(rng):
    """long ridges that make lanes between the bases"""
    n = [str(k) for k in rng.choice(["hill", "plateau", "water"], 2)]
    y = int(rng.integers(8, 12))
    return [dict(kind=n[0], shape="way", width=int(rng.integers(4, 7)), points=[[20, 32 - y], [44, 32 - y]]),
            dict(kind=n[1], shape="blob", at=[14, 32], size=[8, 16])], "corners"


@idea
def outlines(rng):
    """the outlines of regions of the game's own levels, drawn with other materials"""
    return [dict(kind=str(k), shape="outline", pick=float(rng.random())) for k in rng.choice(
        ["plateau", "water", "hill", "patch"], 3, replace=False, p=[.4, .25, .2, .15])], "corners"


def accent(rng, at):
    """a smaller region, sometimes with another inside: a pond on a rise, a hill in a field"""
    w, h = int(rng.integers(8, 17)), int(rng.integers(7, 13))
    kind = str(rng.choice(["plateau", "hill", "water", "patch", "hollow"], p=[.38, .2, .2, .12, .1]))
    out = [dict(kind=kind, shape=str(rng.choice(["blob", "round", "square"], p=[.6, .3, .1])), at=at, size=[w, h])]
    if kind != "hill" and min(w, h) >= 9 and rng.random() < .55:
        out.append(dict(kind=str(rng.choice(["water", "patch", "plateau", "hill"])), shape="round", at=at, size=[w - 5, h - 5]))
    return out


def accents(rng, n):
    """smaller regions around the main ones"""
    out = []
    for _ in range(n):
        a, d = rng.uniform(0, np.pi), rng.uniform(10, 27)
        x, z = 32 + d * cos(a) * 1.15, 32 - d * sin(a) * 1.15
        out += accent(rng, [int(np.clip(x, 5, 59)), int(np.clip(z, 5, 59))])
    return out


def bases(rng, where, teams):
    """where half of the teams start: the other half is across the map"""
    j = lambda v, n=2: int(v + rng.integers(-n, n + 1))   # noqa: E731
    if teams > 4:                                           # the corners and the middle of two sides, as far apart as they go
        e = int(rng.integers(10, 13))
        return [[e, e], [64 - e, e], [j(32), e] if rng.random() < .5 else [e, j(32)]]
    e = int(rng.integers(12, 16))
    if teams == 2:
        return [[j(e), j(32, 8)]] if rng.random() < .5 else [[j(e + 2), j(e + 2)]]
    if where == "sides":
        return [[j(32), e], [e, j(32)]]
    if where == "banks":
        return [[j(e, 1), e], [64 - e, j(e, 1)]]
    return [[e, j(e, 1)], [64 - e, j(e, 1)]]


def layouts(rng, crazy, what=""):
    """(the first idea's name, the regions of as many as the degree has, where the first wants the bases)"""
    word = what or str(rng.choice(list(IDEAS)))
    regions, where = IDEAS[word](rng)
    for other in rng.permutation([k for k in IDEAS if k != word])[:crazy.layouts - 1]:
        regions += IDEAS[str(other)](rng)[0]
    return word, regions, where


def small(rng, teams, goal, crazy, what):
    """a layout of the size of the game's maps, as its own are: (idea, fold, regions, bases, crates, flags)"""
    word, regions, where = layouts(rng, crazy, what)
    fold = 4 if teams == 4 and where in ("corners", "sides") and rng.random() < .15 else 2
    start = bases(rng, where, teams)
    if fold == 4:
        start = start[:1]
        regions = regions[:2 * crazy.layouts]
    some = (2, 5) if fold == 4 else (0, 4) if goal == "capture" else (3, 8)         # Capture needs room for the pens
    regions += accents(rng, round(int(rng.integers(*some)) * crazy.more))
    crates = [[32, 32]] if rng.random() < .75 else []
    d = int(rng.integers(13, 20))
    if fold == 4:
        crates.append([32, 32 - d])
    else:
        crates += [[32, 32 - d], [32 - d, 32]] if teams == 4 else [[32, 32 - d]]
    if teams > 4:                               # crates of its own on every team's way to the middle
        crates = [[32, 32]] + [[32 + (x - 32) * .55, 32 + (z - 32) * .55] for x, z in start]
    elif rng.random() < .35:
        crates = [[32 + (x - 32) * .55, 32 + (z - 32) * .55] for x, z in start] + crates[:1]
    flags = []
    if goal == "domination":                    # the flags take the best places, the crates fall between them
        flags = [[32, 32]] if rng.random() < .5 else []
        turn = rng.uniform(0, np.pi)
        r = int(rng.integers(11, 18))
        flags.append([round(32 + r * cos(turn)), round(32 + r * sin(turn))])
        if fold == 2 and not (len(flags) == 1 and rng.random() < .3):
            flags.append([round(32 - r * sin(turn)), round(32 + r * cos(turn))])
        crates = [p for p in crates if p != [32, 32] or len(flags) < 3] or [[32, 32 - d]]
    return word, fold, regions, start, crates, flags


def ring_of_bases(rng, teams, fold, side):
    """the bases evenly round the map, along its four sides; fewer teams start nearer the middle, or they never meet"""
    inset = 12 if teams > 4 else 12 + (side - 64) // 5
    wide = side - 2 * inset
    step = 4 * wide / teams
    first, out = float(rng.uniform(0, step)), []
    for i in range(teams // fold):
        k, along = divmod(first + i * step, wide)
        x, z = ((along, 0), (wide, along), (wide - along, wide), (0, wide - along))[int(k) % 4]
        out.append([round(inset + x), round(inset + z)])
    return out


def shifted(regions, by):
    """a layout of the game's size in the middle of a bigger map; what comes from the map's side still does"""
    out = []
    for s in regions:
        s = dict(s)
        if "at" in s:
            s["at"] = [v + by for v in s["at"]]
        if "gaps" in s:
            s["gaps"] = [[x + by, z + by, r] for x, z, r in s["gaps"]]
        if "points" in s:
            s["points"] = [[x + by if x else 0, z + by] for x, z in s["points"]]
        out.append(s)
    return out


DISTRICT = 19        # tiles between the smaller places of a bigger map
CENTRE = 21          # how far its middle layout reaches


def big(rng, teams, goal, crazy, side):
    """a bigger map, or one with more teams: one of the layouts in the middle, and small places of the game's own
    measures all around it, more of them and never larger ones"""
    m = side // 2
    word, regions, _ = layouts(rng, crazy, str(rng.choice([k for k in IDEAS if k != "outlines"])))     # outlines are 64 tiles wide
    regions = shifted([s for s in regions if s["shape"] != "outline"], m - 32)
    fold = 4 if teams in (4, 12) and rng.random() < .5 else 2
    start = ring_of_bases(rng, teams, fold, side)
    every = [(x, z) if k == 0 else (side - x, side - z) if k == 2 or fold == 2 else (side - z, x) if k == 1 else (z, side - x)
             for x, z in start for k in range(fold)]
    room = 14 if goal == "capture" else 11                              # Capture needs it for the pens
    for z in range(DISTRICT // 2, m + 1, DISTRICT):
        for x in range(DISTRICT // 2, (m if fold == 4 else side) + 1, DISTRICT):
            at = [int(np.clip(v + rng.integers(-4, 5), 6, side - 6)) for v in (x, z)]
            if hypot(at[0] - m, at[1] - m) > CENTRE and all(hypot(at[0] - p, at[1] - q) > room for p, q in every) and rng.random() < min(.6 * crazy.more, .95):
                regions += accent(rng, at)
    near = [[m + (x - m) * f, m + (z - m) * f] for x, z in start for f in [1 - 14 / max(hypot(x - m, z - m), 28)]]
    crates = [[m, m]] + near
    for x, z in start if teams <= 6 and side > 64 else []:              # and between two teams, so that no way is without
        a, r = atan2(z - m, x - m) + np.pi / teams, side * float(rng.uniform(.2, .32))
        crates.append([m + r * cos(a), m + r * sin(a)])
    flags = []
    if goal == "domination":
        turn, r = float(rng.uniform(0, np.pi)), side * float(rng.uniform(.17, .27))
        flags = [[m, m]] + [[round(m + r * cos(turn + a)), round(m + r * sin(turn + a))] for a in ((0, np.pi / 2) if fold == 2 else (0,))]
        crates = crates[1:]
    return word, fold, regions, start, crates, flags


def plan(kit, seed, teams=4, name="", what="", goal="deathmatch", crazy=DEGREES[0], side=64):
    """a plan for one level; the same seed gives the same plan. what: one of IDEAS, or any"""
    rng = np.random.default_rng(seed)
    word, fold, regions, start, crates, flags = small(rng, teams, goal, crazy, what) if side == 64 and teams <= SMALL_MOST else big(rng, teams, goal, crazy, side)
    more = {"points": flags} if flags else {}
    if side != 64:
        more["size"] = side
    return {"name": name, "goal": goal, "world": kit.world.name, "textures": kit.entry, "teams": teams, "symmetry": fold, "seed": int(seed),
            "idea": word, "ground": int(rng.random() < .3), "rim": {"depth": round(float(rng.uniform(2, 4.2)), 1), "steps": int(rng.random() < .6)},
            "regions": regions, "landmark": bool(rng.random() < .6), "bases": start, "crates": crates,
            "furniture": round(float(rng.uniform(.14, .3)), 3), "flowers": round(float(rng.uniform(.02, .06)), 3),
            "props": int(rng.integers(12, 34)), **more}
