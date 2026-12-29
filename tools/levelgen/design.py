"""The automatic designer: writes plans (docs/LEVELGEN.md) the way the game's battle maps are laid out.

Its rules are the ones measured on the 45 levels: the map is the same after a half turn, the bases are level and equally
far from their enemies and from the crates, one crate zone is contested in the middle, the hills close the border.
"""
import numpy as np

MOST_TEAMS = {"deathmatch": 6, "domination": 6, "capture": 4, "bombball": 4}      # that these designs have room for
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


def accents(rng, n):
    """smaller regions around the main ones, some with another inside: a pond on a rise, a hill in a field"""
    out = []
    for _ in range(n):
        a, d = rng.uniform(0, np.pi), rng.uniform(10, 27)
        x, z = 32 + d * np.cos(a) * 1.15, 32 - d * np.sin(a) * 1.15
        at = [int(np.clip(x, 5, 59)), int(np.clip(z, 5, 59))]
        w, h = int(rng.integers(8, 17)), int(rng.integers(7, 13))
        kind = str(rng.choice(["plateau", "hill", "water", "patch", "hollow"], p=[.38, .2, .2, .12, .1]))
        out.append(dict(kind=kind, shape=str(rng.choice(["blob", "round", "square"], p=[.6, .3, .1])), at=at, size=[w, h]))
        if kind != "hill" and min(w, h) >= 9 and rng.random() < .55:
            out.append(dict(kind=str(rng.choice(["water", "patch", "plateau", "hill"])), shape="round", at=at, size=[w - 5, h - 5]))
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


def plan(kit, seed, teams=4, name="", what="", goal="deathmatch"):
    """a plan for one level; the same seed gives the same plan. what: one of IDEAS, or any"""
    rng = np.random.default_rng(seed)
    word = what or str(rng.choice(list(IDEAS)))
    regions, where = IDEAS[word](rng)
    fold = 4 if teams == 4 and where in ("corners", "sides") and rng.random() < .15 else 2
    start = bases(rng, where, teams)
    if fold == 4:
        start = start[:1]
        regions = regions[:2]
    some = (2, 5) if fold == 4 else (0, 4) if goal == "capture" else (3, 8)         # Capture needs room for the pens
    regions += accents(rng, int(rng.integers(*some)))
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
    if goal == "domination":                    # the flags take the best places, the crates fall between them
        flags = [[32, 32]] if rng.random() < .5 else []
        turn = rng.uniform(0, np.pi)
        r = int(rng.integers(11, 18))
        flags.append([round(32 + r * float(np.cos(turn))), round(32 + r * float(np.sin(turn)))])
        if fold == 2 and not (len(flags) == 1 and rng.random() < .3):
            flags.append([round(32 - r * float(np.sin(turn))), round(32 + r * float(np.cos(turn)))])
        crates = [p for p in crates if p != [32, 32] or len(flags) < 3] or [[32, 32 - d]]
    more = {"points": flags} if goal == "domination" else {}
    return {"name": name, "goal": goal, "world": kit.world.name, "textures": kit.entry, "teams": teams, "symmetry": fold, "seed": int(seed),
            "idea": word, "ground": int(rng.random() < .3), "rim": {"depth": round(float(rng.uniform(2, 4.2)), 1), "steps": int(rng.random() < .6)},
            "regions": regions, "landmark": bool(rng.random() < .6), "bases": start, "crates": crates,
            "furniture": round(float(rng.uniform(.14, .3)), 3), "flowers": round(float(rng.uniform(.02, .06)), 3),
            "props": int(rng.integers(12, 34)), **more}
