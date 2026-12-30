"""What a battle is about, besides the last team standing: Domination's points, Capture's pens, Bomb Ball's goals.

Each needs something on the map (placed here) and a script (docs/FORMATS.md, "Mission script"), which names places on
the map: it is written for the level, with the game's own script of that battle type as the example.
"""
import math
import os
import struct
import sys

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_mission  # noqa: E402
from .exact import cos, sin  # noqa: E402
from . import size as SZ


GOALS = ("deathmatch", "domination", "capture", "bombball")
KIND = {name: k for k, name in tb_mission.BATTLES.items()}
MOST_TEAMS = {"deathmatch": 12, "domination": 12, "capture": 4, "bombball": 4}      # on a made map: the last two need a place and rules of their own for every team
PENS = {}                       # level: its pens' zones, read once
CLOCK = 5000                    # ms a point is held for each point of the score, as on the game's maps


def slot_of(entry, goal):
    """the script of the game's battle of this type on this level, or None"""
    return dict(tb_mission.MISSION_SLOTS.get(entry - 512, ())).get(KIND[goal])


def level_for(world, goal):
    """the level of a world whose textures and models a goal needs, None when the world has none"""
    if goal in ("capture", "bombball"):
        return next((e for e in world.entries if slot_of(e, goal) is not None), None)
    return next((e for e in world.entries if slot_of(e, goal) is not None), world.entries[0])


def _script(kit, goal):
    slot = slot_of(kit.entry, goal)
    if slot is None:
        slot = tb_mission.battle_slot(kit.entry - 512, KIND[goal])
    return tb_mission.parse(tb_mission.disc_bytes(slot))


# ------------------------------------------------------- places on the map ---
def zone_middle(zone):
    """a zone of a script of the game's own, whose levels are all of 64 tiles, as tiles: its middle and its width"""
    x, z, w, h = zone
    return (x + w / 2) / 2, (2 * SZ.SIZES[0] - 1 - z - h / 2) / 2, w / 2


def zone_at(x, z, tiles):
    n = int(tiles * 2)
    return [int(2 * x - n / 2), int(2 * SZ.N - 1 - n / 2 - 2 * z), n, n]


def pens(kit):
    """[(piece, its zone's width in tiles)]: the pens of the game's own Capture map with these textures"""
    out = []
    for r in tb_mission.to_model(_script(kit, "capture"))["records"]:
        if r["t"] != 3 or r["mode"] != 6:
            continue
        x, z, wide = zone_middle(r["zones"][0])
        for p in kit.pieces:
            (a, b), (h, w) = p.piece.at, p.size
            if p.piece.level is kit.level and 7 <= h <= 11 and 7 <= w <= 11 and abs(b + w / 2 - x) <= 1 and abs(a + h / 2 - z) <= 1 and p not in [q for q, _ in out]:
                out.append((p, wide))
    return out


def belongs(piece):
    """is a piece part of a battle type's own ground: a pen, or a pitch's lines and stripes"""
    entry = int(os.path.basename(piece.level.folder))
    if slot_of(entry, "bombball") is not None:
        return int(piece.height.max() - piece.height.min()) < 8
    if slot_of(entry, "capture") is None:
        return False
    if entry not in PENS:
        PENS[entry] = [zone_middle(r["zones"][0]) for r in tb_mission.to_model(tb_mission.parse(tb_mission.disc_bytes(
            slot_of(entry, "capture"))))["records"] if r["t"] == 3 and r["mode"] == 6]
    (r, c), (h, w) = piece.at, piece.tiles.shape
    return any(c <= x <= c + w and r <= z <= r + h for x, z, _ in PENS[entry])


def place_pens(b):
    """a pen beside each base: where the team's animal starts and where the others' are brought"""
    from .build import Failed
    c, found = b.canvas, pens(b.kit)
    c.pens = [None] * len(c.pads)
    for i in range(0, len(c.pads), b.folds):
        x, z = c.pads[i]
        spots = [(abs(d - 7.5) * .5 + b.rng.uniform(0, 1.5), x + d * cos(a), z + d * sin(a))
                 for d in np.arange(6, 16, .5) for a in np.arange(0, 2 * math.pi, .2)]
        for _, px, pz in sorted(spots):
            piece, wide = found[b.rng.integers(len(found))]
            h, w = piece.size
            r, q = round(pz - h / 2), round(px - w / 2)
            if b.place(piece, r, q, (0, False), 0):
                for k, p in enumerate(b.orbit(q + w / 2, r + h / 2)):
                    c.pens[i + k] = (*p, wide)
                break
        else:
            raise Failed("no room for a pen")


def place_goals(b):
    """a pair of goal posts before each base's pad, on the side of the middle"""
    c = b.canvas
    posts = b.models("football_goal")
    (model, profile, low, r2), _ = posts[0]
    for x, z in c.pads:
        dx, dz = (np.sign(SZ.M - x), 0) if abs(SZ.M - x) >= abs(SZ.M - z) else (0, np.sign(SZ.M - z))
        for s in (-1.1, 1.1):
            c.prop(model, x + dx * .9 + dz * s, z + dz * .9 + dx * s, profile, 0, low, r2)


def place_points(b):
    """Domination's points: a flag to take in the middle of level ground, the same for every team"""
    from .build import Failed
    c = b.canvas
    c.points = []
    (model, profile, low, r2), _ = b.models("base_flag")[0]
    for x, z in b.plan.get("points", [[SZ.M, SZ.M], [SZ.M, SZ.M - 12]]):
        middle = b.folds > 1 and abs(x - SZ.M) + abs(z - SZ.M) < 1
        away = [(p, q, 8) for p, q in c.pads] + [(p, q, 6) for p, q in c.points]
        spot = ((float(SZ.M), float(SZ.M)) if b.flat(SZ.M, SZ.M, 1) else None) if middle else b.near(x, z, 2, 9, away)
        if not spot:
            continue
        for p in [spot] if middle else b.orbit(*spot):
            c.points.append(p)
            c.prop(model, *p, profile, 0, low, r2)
            b.keep(*p, 2.5)
    if len(c.points) < 2:
        raise Failed("no room for the points to take")
    c.points = c.points[:6]


def route(b, points=12):
    """the way the animals walk, a loop around the middle clear of every slope"""
    from .build import Failed
    wall = b.canvas.blocked() | ~b.reach
    for far in (9, 11, 7, 13, 15, 17, 5):
        ring = [(SZ.M + far * cos(2 * math.pi * k / points), SZ.M + far * sin(2 * math.pi * k / points)) for k in range(points)]
        steps = [(p[0] + (q[0] - p[0]) * t, p[1] + (q[1] - p[1]) * t) for p, q in zip(ring, ring[1:] + ring[:1]) for t in np.arange(0, 1, .1)]
        if not any(wall[int(z), int(x)] for x, z in steps):
            return ring
    raise Failed("no way around the middle for the animals")


def route_bytes(ring):
    """PLD s16 with one route (docs/FORMATS.md, "Waypoint record")"""
    p = np.round((np.array(ring) - SZ.M) * 512)
    ahead = np.roll(p, -1, 0) - p
    far = np.sqrt((ahead * ahead).sum(1))         # whole numbers and a root: the same everywhere, which np.hypot is not
    side = np.stack([ahead[:, 1], -ahead[:, 0]], 1) / far[:, None]
    if (side * p).sum() < 0:
        side = -side
    out = (side + np.roll(side, 1, 0)) / 2 * 4096
    return struct.pack("<3I", 1, 0, len(p)) + b"".join(
        struct.pack("<4hI", *(int(v) for v in (*p[i], *out[i])), int(far[i])) for i in range(len(p)))


def animals(kit, pens_):
    """PLD s6: each team's animal in its pen, on route 1"""
    unit = struct.unpack_from("<H", kit.level.sec[6], 4)[0]
    return struct.pack("<2H", len(pens_), len(pens_)) + b"".join(
        struct.pack("<2H2h", unit, 256 | i, round((x - SZ.M) * 512), round((z - SZ.M) * 512)) for i, (x, z, _) in enumerate(pens_))


# ----------------------------------------------------------------- scripts ---
def _sensor(n, mode, scope, teams=(), zone=None, owner=-1):
    return {"t": 3, "id": n, "mode": mode, "scope": scope, "enabled": -1, "strength": 0, "owner": owner, "units": [],
            "teams": None if teams is None else [list(t) for t in teams], "props": [], "items": [], "zones": [zone] if zone else []}


def _rule(mode, points, conds, rearm, objs=(), units=()):
    return {"t": 1, "mode": mode, "ownerPoints": points, "otherPoints": 0, "unread": [0, 0], "zones": [],
            "unitsRandom": [list(u) for u in units], "unitsAt": [], "conds": conds, "objs": [list(o) for o in objs],
            "props": [], "crates": [], "anims": [], "rearm": rearm, "strengths": [], "spawnProps": []}


def _cond(sensor, op, value):
    return {"t": 4, "a": sensor, "op": op, "value": value, "b": -1}


def domination(points, teams, worth=1):
    """a point taken shows its team's colour and gives it 1 every 5 seconds; worth: how many the one in the middle gives"""
    n = len(points)
    at = [[int(2 * x), int(2 * SZ.N - 2 * z)] for x, z in points]
    playing = [[t, 0] for t in range(teams)] if teams <= 4 else None      # a sensor lists 4 at most; None: any team
    return [{"t": 11, "team": 9, "health": -1, "x": x, "z": z} for x, z in at] \
        + [_sensor(i, 4, 1, playing, zone_at(*p, 2)) for i, p in enumerate(points)] \
        + [_sensor(n + i, 5, 0) for i in range(n)] \
        + [_rule(6, 0, [2 * i, 2 * i + 1], [i], [at[i]]) for i in range(n)] \
        + [_rule(-1, worth if points[i] == (SZ.M, SZ.M) else 1, [2 * n + 2 * i, 2 * n + 2 * i + 1], [n + i]) for i in range(n)] \
        + [c for i in range(n) for c in (_cond(i, 13, 1), _cond(n + i, 15, -1))] \
        + [c for i in range(n) for c in (_cond(n + i, 0, CLOCK), _cond(n + i, 15, -1))]


def capture(pens_, unit):
    """an animal of another team brought to the pen: 10, and 5 more with one's own at home"""
    n, out = len(pens_), []
    for i, (x, z, wide) in enumerate(pens_):
        zone = zone_at(x, z, wide)
        out += [_sensor(2 * i, 6, 2, [[i, 1]], zone, i),
                _sensor(2 * i + 1, 6, 2, [[j, 1] for j in range(n) if j != i], list(zone), i)]
    for i in range(n):
        out += [_rule(3, 10, [3 * i], [2 * i, 2 * i + 1], units=[[unit, 1]]), _rule(-1, 5, [3 * i + 1, 3 * i + 2], [])]
    return out + [c for i in range(n) for c in (_cond(2 * i + 1, 0, 1), _cond(2 * i, 0, 1), _cond(2 * i + 1, 0, 1))]


def bombball(pads):
    return [_sensor(i, 6, 0, [[i, 0]], zone_at(x, z, 2), i) for i, (x, z) in enumerate(pads)]


def deathmatch():
    """the battle ends when one team has anybody left: the game counts all the teams there are"""
    return [_sensor(0, 0, 0, [[t, 0] for t in (0, 3, 2, 1)]), _cond(0, 0, 1)]


def black_crates(recs, at, every):
    """(records, the start's actions): recs, and a black crate that falls at a place every so many seconds: one of the map's two
    toys and then the other, a rule each that makes the other ready again. The second starts the clock again"""
    n = {t: sum(r["t"] == t for r in recs) for t in (1, 3, 4)}            # records name one another by their place among their type
    clock, one, two, again = n[3], n[4], n[4] + 1, n[4] + 2
    x, z = int(2 * at[0]), int(2 * SZ.N - 1 - 2 * at[1])
    return recs + [_sensor(clock, 5, 0), dict(_rule(-1, 0, [one], [n[1] + 1]), crates=[[x, z, 0, 0]]), dict(_rule(-1, 0, [two, again], [n[1]]), crates=[[x, z, 0, 1]]),
                   _cond(clock, 2, every * 1000), _cond(clock, 2, 2 * every * 1000), _cond(clock, 15, -1)], [again]


def script(kit, canvas, goal, black=0, worth=1):
    """rules/<goal>.bin of the package. black: seconds between two black crates, 0 none; worth: of Domination's middle flag"""
    ms = _script(kit, goal)
    m = tb_mission.to_model(ms)
    old = m["records"]
    if goal == "domination":
        recs = domination(canvas.points, len(canvas.pads), worth)
    elif goal == "capture":
        n = len(canvas.pads)                     # the animals' health, and whose they are (an animal's team: owner + 4)
        own = [dict(r, enemies=[e for e in r["enemies"] if e < n]) for r in old if r["t"] == 8 and r["team"] < 4 + n]
        recs = [r for r in old if r["t"] == 2] + own + capture(canvas.pens, struct.unpack_from("<H", kit.level.sec[6], 4)[0])
    elif goal == "bombball":
        recs = bombball(canvas.pads)
    else:
        recs = deathmatch()
    m["start"] = []
    if black:
        recs, m["start"] = black_crates(recs, canvas.centre, black)
    if goal == "deathmatch":
        last = dict(next(r for r in old if r["t"] == 5), conds=[0])
    else:
        n = len(canvas.pads)
        last = dict(next(r for r in old if r["t"] == 14), teams=list(range(n)) if n <= 4 else None, conds=[])      # None: every team
    m["records"] = recs + [last]
    return tb_mission.serialize(tb_mission.from_model(m, ms))
