"""What makes a battle more than crates: turrets, vehicles, launch pads, timed power-ups and Bomb Ball's items, put where a
plan says (docs/LEVELGEN.md, "Special things"). How the game uses each is measured on its own levels."""
import math
import os
import sys
from collections import Counter

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_level  # noqa: E402
import tb_statics  # noqa: E402

from . import shapes  # noqa: E402
from .canvas import FREE, KEPT  # noqa: E402
from .degrees import DEGREES  # noqa: E402
from .exact import atan2, cos, hypot, sin  # noqa: E402
from .level import Hidden, Turret, read  # noqa: E402
from . import size as SZ

# what the player may ask for or do without, by the plan's key and, for turrets, how they fire
KINDS = {"manual": "turrets a buddy climbs on to fire", "auto": "turrets that fire by themselves", "vehicles": "vehicles waiting on the map",
         "jumps": "launch pads that throw a buddy to another place", "powerups": "power-ups that drop from time to time",
         "items": "weapons and power-ups lying about when a Bomb Ball match starts",
         "bigpads": "pads of 3 x 3 crates for every team, which build six bigger piles too"}
ASKED = {"bigpads"}  # only on a map when asked for: the others are, unless told otherwise
# name: the extra list's type, fired by a buddy and by itself (docs/FORMATS.md, "Static objects")
TURRETS = {"cannon": (113, 115), "gatling": (116, 117), "homing": (133, 121), "flame": (122, 123), "ice": (124, 125),
           "laser": (126, 127), "fourpack": (128, 129), "deathray": (131, 132)}
# the kinds each world's own levels have, the usual one first
USUAL = {"park": ("cannon", "gatling"), "farm": ("cannon",), "desert": ("homing",), "woods": ("homing", "fourpack", "flame"),
         "snow": ("ice", "flame", "gatling"), "jungle": ("gatling",), "temple": ("homing", "fourpack", "gatling"), "space": ("laser",)}
# the level of each world whose textures have launch pads, where the usual ones have none; park and temple have none at all
PADS_IN = {"farm": 517, "desert": 522, "woods": 526, "snow": 528}
TOYS_TANK = "tank from the toys"      # the PC port's: the vehicle this battle's crates build
MOST_KINDS = 4       # a battle has room for 8 kinds of vehicle and turret, and what its crates build takes the others
MOST = 12            # placed turrets and vehicles on a map of the game's size (more on a bigger one): its own battles have up to 5
ROOM = 18            # and never more than this on any map: a battle holds no more, those that crates build included
FREE = 4             # of them the AI is asked to leave for what crates build
NEAR = 14            # tiles from an enemy's base within which a turret that fires by itself is unfair
CARRIER = 6          # the type under a vehicle the port names in the last field: what an older one shows
POWERS = ("speed up", "gun frenzy", "pumped up", "ammo cache", "shield", "jet pack", "rocket boots", "big slap", "base repair",
          "teleporter", None, "super vision", "floater", "break weapon", "freeze", "phreak", "fishy", "heavy boots", None, "random")
FIRST_POWER = 64     # toy number of the first of them


class Names:
    """the toys' names, from the player's disc: {name: toy} of what can lie on the ground, {name: number} of vehicles"""
    kept = {}

    def __new__(cls, data):
        if data not in cls.kept:
            self = object.__new__(cls)
            table = tb_statics.parse_toys(read(os.path.join(data, "0953", "TOYS.BIN")))
            self.toys, self.vehicles = {}, {}
            for i, name in tb_level.toy_names().items():
                kind, n = table[i]
                if kind == tb_statics.VEHICLE_CLASS and not 30 <= n <= 45:         # 30 to 45 are the turrets
                    self.vehicles.setdefault(name.lower(), n)
                elif kind in (0, 2) and name.lower() != "pistol":                  # the pistol stops the loading
                    self.toys.setdefault(name.lower(), i)
            cls.kept[data] = self
        return cls.kept[data]


def facing(dx, dz):
    """the extra list's angle of something that looks that way: 0 north, 1024 east"""
    return round(atan2(dx, -dz) / math.tau * 4096) & 4095


def _middle_first(t, x, z):
    if "turn" in t:
        return t["turn"] * 1024
    dx, dz = SZ.M - x, SZ.M - z
    return facing(dx, dz) if hypot(dx, dz) > 12 else facing(-dx, -dz)       # in the middle: outwards


def _put(b, record, x, z, angle, stand):
    """a turret or a vehicle and its copies on level ground; stand: on something raised, as most of the game's are"""
    c = b.canvas
    if stand:
        for op in ((k, False) for k in b.rng.permutation(4)):
            plinths = [p for p in b.kit.pieces if len(p.piece.turrets) == 1 and max(p.size) <= 5 and not p.piece.props]
            for i in b.rng.permutation(len(plinths))[:4]:
                p = plinths[i]
                h, w = p.size
                was = len(c.turrets)
                if any(b.place(p, round(z - h / 2) + a, round(x - w / 2) + q, (int(op[0]), False), 1) for a in (0, 1, -1) for q in (0, 1, -1)):
                    new = c.turrets[was:]
                    for k, t in enumerate(new):
                        c.turrets[was + k] = t._replace(kind=record[0], yaw=angle(t.x, t.z), raw=_raw(record))
                    return new
        if b.flat(round(x), round(z), 3):
            x, z = float(round(x)), float(round(z))
            edges = b.bands("plateau", int(c.at[int(z), int(x)]))      # the edge the game uses most
            if edges:
                b.draw("plateau", shapes.around(shapes.octagon(x, z, 2), b.folds), {"edge": max(range(len(edges)), key=lambda i: edges[i][2])})
    spot = min(((hypot(q + .5 - x, r + .5 - z), q + .5, r + .5) for r in range(max(int(z) - 3, 1), min(int(z) + 4, SZ.N - 1))
                for q in range(max(int(x) - 3, 1), min(int(x) + 4, SZ.N - 1))
                if b.level_tile(q + .5, r + .5) and not b.wet(int(c.at[r, q]))), default=None)
    if x == round(x) and z == round(z) and b.even(x, z, 1) and not b.wet(int(c.at[int(z), int(x)])):
        spot = 0, x, z
    if not spot:
        return []
    out = []
    for px, pz in b.orbit(*spot[1:]):
        out.append(Turret(px, pz, c.ground_at(px, pz), record[0], angle(px, pz), _raw(record)))
        b.keep(px, pz, 1.6)
    c.turrets += out
    return out


def _raw(record):
    kind, last = record
    return (0, 0, 0, 0, 0, kind, 0, 0, 0, last)


def owners(pads, x, z):
    """[(how far, which base)], the nearest first: a turret belongs to the nearest"""
    return sorted((hypot(px - x, pz - z), i) for i, (px, pz) in enumerate(pads))


def turrets(b):
    c = b.canvas
    for t in b.plan.get("turrets", []):
        auto, (x, z) = bool(t.get("auto")), t["at"]
        for px, pz in b.orbit(x, z)[:1]:
            far = owners(c.pads, px, pz)
        if far[0][0] < 5:
            b.notes.append(f"a turret at {t['at']} is on top of a base: at least 5 tiles away")
            continue
        if auto and (far[1][0] < NEAR or far[1][0] - far[0][0] < 3):
            b.notes.append(f"a turret that fires by itself at {t['at']} is nobody's or too near an enemy base: it belongs to the nearest "
                           f"base, which must be 3 tiles nearer than the next, and the next at least {NEAR} away")
            continue
        if not _put(b, (TURRETS[t["turret"]][auto], 0), x, z, lambda p, q, t=t: _turned(b, t, p, q), t.get("stand", True)):
            b.notes.append(f"no level ground for a turret at {t['at']}")


def _turned(b, t, x, z):
    if "turn" not in t:
        return _middle_first(t, x, z)
    places = b.orbit(*t["at"])                               # each copy turned with its place
    k = min(range(len(places)), key=lambda i: hypot(places[i][0] - x, places[i][1] - z))
    return (t["turn"] * 1024 + k * 4096 // b.folds) & 4095


def vehicles(b):
    known = Names(b.kit.data).vehicles
    for t in b.plan.get("vehicles", []):
        name = t["vehicle"].lower().strip()
        if name != TOYS_TANK and name not in known:
            b.notes.append(f"there is no vehicle {t['vehicle']!r}")
            continue
        record = (CARRIER, 1) if name == TOYS_TANK else (CARRIER, 0x100 + known[name])
        if owners(b.canvas.pads, *t["at"])[0][0] < 4:
            b.notes.append(f"a vehicle at {t['at']} is on top of a base: at least 4 tiles away")
        elif not _put(b, record, *t["at"], lambda p, q, t=t: _turned(b, t, p, q), False):
            b.notes.append(f"no level, dry ground for a vehicle at {t['at']}")


def launch_pads(kit):
    """the pieces that are one launch pad, the plainest first"""
    out = [p for p in kit.pieces if len(p.piece.jumps) == 1 and p.piece.jumps[0][4] and max(p.size) <= 6 and p.area >= 8 and p.top < 16]
    return sorted(out, key=lambda p: (bool(p.piece.turrets), bool(p.piece.props), abs(p.area - 9)))


def jumps(b):
    """launch pads and where they throw: canvas.tunnels, [(partner, flags, x0, z0, x1, z1)]"""
    c, pads = b.canvas, launch_pads(b.kit)
    for t in b.plan.get("jumps", []):
        start, end, both = t["from"], t["to"], bool(t.get("back"))
        if not pads:
            b.notes.append("this look has no launch pads")
            return
        if not 6 <= hypot(start[0] - end[0], start[1] - end[1]) <= 45:
            b.notes.append(f"a launch pad throws 6 to 45 tiles far, not from {start} to {end}")
            continue
        ends = b.orbit(*end)
        twin = [k for k, p in enumerate(ends) if hypot(p[0] - start[0], p[1] - start[1]) < 3]    # it throws to its own copy
        got = _pad(b, pads, start)
        if not got and b.plan.get("idea") and not twin:      # the automatic designer: anywhere around will do
            for a in b.rng.permutation(12):
                x, z = (start[0] + 9 * cos(a * math.pi / 6), start[1] + 9 * sin(a * math.pi / 6))
                if not got and 6 < x < SZ.N - 6 and 6 < z < SZ.N - 6 and hypot(x - end[0], z - end[1]) > 8:
                    got = _pad(b, pads, (x, z))
                    if got:
                        t["from"] = [round(x), round(z)]     # the plan says where it is
        if not got:
            b.notes.append(f"no room for a launch pad near {start}: it needs about 8 x 8 tiles of level, empty ground, and "
                           "12 x 12 where a bed of its own ground is laid under it first: leave it a clearing")
            continue
        n = len(c.tunnels)
        if twin:
            step = (b.folds - twin[0]) % b.folds
            c.tunnels += [((k + step) % b.folds + n, 0x100 | v, *box) for k, (*box, v) in enumerate(got)]
            continue
        there = _pad(b, pads, end) if both else _landing(b, end, got[0][4])
        if not there:
            b.notes.append(f"nowhere level to land near {end}")
            there = _landing(b, end, got[0][4], 9)
            if not there:                                    # a pad that throws nowhere stays a picture
                continue
        f = len(got)
        c.tunnels += [(n + f + k, 0x100 | v, *box) for k, (*box, v) in enumerate(got)]
        c.tunnels += [(n + k, (0x100 if both else 0) | v, *box) for k, (*box, v) in enumerate(there)]


def _pad(b, pads, at):
    """a launch pad and its copies near a place, on its own ground: a small bed of it is made when there is none"""
    c, n, guns = b.canvas, len(b.canvas.jumps), len(b.canvas.turrets)
    around = sorted((a * a + q * q, a, q) for a in range(-4, 5) for q in range(-4, 5))
    for bed in (False, True):
        for p in pads[:12]:
            h, w = p.size
            if bed and not _bed(b, p, at):
                continue
            for _, a, q in around:
                if b.place(p, round(at[1] - h / 2) + a, round(at[0] - w / 2) + q, (0, False), 0 if bed else 1):
                    del c.turrets[guns:]                     # space's pads have a turret of the game's on them
                    return c.jumps[n:]
    return []


def _bed(b, piece, at):
    """ground of the piece's kind under it, where the ground has an edge to it"""
    x, z = round(at[0]), round(at[1])
    r = (max(piece.size) + 1) // 2 + 2
    spot = b.near(x, z, r + 1, 5)
    if not spot:
        return False
    under = int(b.canvas.at[int(spot[1]), int(spot[0])])
    for kind in ("patch", "plateau", "hollow", "water"):
        for i, (band, side, _) in enumerate(b.bands(kind, under)):
            if (band.high if side == "high" else band.low) == piece.ground and under != piece.ground:
                return b.draw(kind, shapes.around(shapes.octagon(*spot, r), b.folds), {"edge": i}).any()
    return False


def _landing(b, at, effect, reach=5):
    spot = b.near(*at, 1, reach) or b.near(*at, .5, reach)
    if not spot:
        return []
    out = []
    for x, z in b.orbit(*spot):
        b.keep(x, z, 1.5)
        out.append((x - .5, z - .5, x + .5, z + .5, effect))
    return out


def powerups(b):
    c = b.canvas
    for i, t in enumerate(b.plan.get("powerups", [])):
        x, z = t["at"]
        busy = [(p, q, 2.5) for p, q in c.pads] + [(v.x, v.z, 2) for v in c.turrets] + [
            ((s[:, 1].mean() + .5) / 2, (s[:, 0].mean() + .5) / 2, 3) for s in map(np.array, c.zones)]
        spot = min(((hypot(q + .5 - x, r + .5 - z) + 5 * any(hypot(q + .5 - p, r + .5 - v) < d for p, v, d in busy), q + .5, r + .5)
                    for r in range(SZ.N) for q in range(SZ.N) if abs(q + .5 - x) < 4 and abs(r + .5 - z) < 4 and b.level_tile(q + .5, r + .5) and not b.wet(int(c.at[r, q]))), default=None)
        if abs(x - SZ.M) + abs(z - SZ.M) < 1 and b.even(SZ.M, SZ.M, 1):
            spot = 0, float(SZ.M), float(SZ.M)
        if not spot:
            b.notes.append(f"no level, dry ground for a power-up at {t['at']}")
            continue
        row = {"once": False, "every": t.get("every", 60), "start": t.get("start", 20 + 10 * i), "end": 0,
               "items": [FIRST_POWER + POWERS.index(v) for v in t["drops"]]}
        for p in dict.fromkeys(b.orbit(*spot[1:])):
            c.powerups.append(p)
            c.timers.append(row)
            if c.use[int(p[1]), int(p[0])] == FREE:
                c.use[int(p[1]), int(p[0])] = KEPT


def items(b):
    """Bomb Ball: what lies about at the start. Without a name: what the crates would build, as in the game's own two"""
    c, known = b.canvas, Names(b.kit.data).toys if any(t.get("item") for t in b.plan.get("items", [])) else {}
    for i, t in enumerate(b.plan.get("items", [])):
        toy = known.get(str(t.get("item", "")).lower())
        if t.get("item") and toy is None:
            b.notes.append(f"there is no item {t['item']!r}")
            continue
        spot = b.near(*t["at"], .5, 4)
        if not spot:
            b.notes.append(f"no level ground for an item at {t['at']}")
            continue
        for p in b.orbit(*spot):
            c.hidden.append(Hidden(*p, 2 if toy is not None else 3 + i % 4))
            c.items.append(-1 if toy is None else toy)


def put(b):
    """everything special of a plan, after the bases and the crate zones"""
    turrets(b)
    vehicles(b)
    jumps(b)
    powerups(b)
    if b.goal == "bombball":
        items(b)


def problems(canvas):
    out = []
    kinds = {(t.kind, t.raw[9]) for t in canvas.turrets if t.raw[9] != 1}
    if len(kinds) > MOST_KINDS:
        out.append(f"{len(kinds)} kinds of turret and vehicle: at most {MOST_KINDS}, or the battle never starts")
    most = min(SZ.most(MOST), ROOM)
    if len(canvas.turrets) > most:
        out.append(f"{len(canvas.turrets)} turrets and vehicles, copies included: at most {most}")
    if len(canvas.powerups) > 12:
        out.append(f"{len(canvas.powerups)} power-up places, copies included: at most 12")
    if len(set(v for v in canvas.items if v >= 0)) > 6:
        out.append("more than 6 different items")
    return out


def there(plan):
    """which of KINDS a plan has"""
    t = plan.get("turrets") or []
    return {k for k, on in (("manual", any(not v.get("auto") for v in t)), ("auto", any(v.get("auto") for v in t)),
                            *((k, bool(plan.get(k))) for k in ("vehicles", "jumps", "powerups", "items"))) if on}


def got(canvas):
    """which of KINDS were really put on a map"""
    fires = {k: ("manual", "auto")[a] for pair in TURRETS.values() for a, k in enumerate(pair)}
    out = {"vehicles" if t.raw[9] else fires.get(t.kind, "vehicles") for t in canvas.turrets}
    return out | {k for k, on in (("jumps", canvas.tunnels), ("powerups", canvas.powerups), ("items", canvas.hidden), ("bigpads", canvas.pad == 3)) if on}


def able(kit, goal):
    """which of KINDS a map with this look and goal can have"""
    out = set(KINDS)
    if not launch_pads(kit):
        out.discard("jumps")
    out.discard("items" if goal != "bombball" else "bigpads")
    return out


PLAIN_POWERS = [p for p in POWERS if p and p not in ("random", "phreak", "fishy", "break weapon", "heavy boots")]    # that nobody is sorry to get


def most_placed():
    """turrets and vehicles a random map may have, copies included"""
    return SZ.most(MOST) if SZ.N == 64 else min(SZ.most(MOST), ROOM - FREE)


def random_ones(rng, kit, plan, want, crazy=DEGREES[0]):
    """special things for the automatic designer: a pair of manual turrets over the middle, one that defends each base, and so on.
    A crazier map has more of them and of any world; a bigger one has them farther out too"""
    fold, start = plan["symmetry"], plan["bases"]
    guns = tuple(TURRETS) if crazy.strange else USUAL[kit.world.name]
    turn, wide = float(rng.uniform(0, math.pi)), (SZ.N - 64) / 2 * .6

    def ring(low, high, lean=0.0):
        r = float(rng.uniform(low, high + wide))
        return [round(SZ.M + r * cos(turn + lean)), round(SZ.M + r * sin(turn + lean))]
    out = {"pads": 3} if "bigpads" in want else {}
    room = most_placed() // fold                             # each is there as many times as the map has copies
    if "manual" in want:
        gun = str(rng.choice(guns))
        out["turrets"] = [{"turret": gun, "at": ring(8, 15)}]
        room -= 1
    if "vehicles" in want:
        out["vehicles"] = [{"vehicle": TOYS_TANK, "at": ring(10, 18, 1.0)}]
        room -= 1
    if "auto" in want and len(start) <= room:                # every base has one, or none
        guards, kinds = [], [str(rng.choice(guns)) for _ in start]
        for (x, z), gun_ in zip(start, kinds):               # beside the way out, 7 to 9 tiles from the base
            a = atan2(SZ.M - z, SZ.M - x) + float(rng.choice([-.7, .7]))
            r = float(rng.uniform(7, 9))
            guards.append({"turret": kinds[0] if crazy.strange else gun_, "auto": True, "at": [round(x + r * cos(a)), round(z + r * sin(a))]})
        out["turrets"] = out.get("turrets", []) + guards
        room -= len(start)
    for i in range(crazy.many * max(1, round(SZ.K / 2)) - 1):       # more of them, while a battle has room
        for key, lean in (("manual", 2.0), ("vehicles", 2.6)):
            if key not in want or not room:
                continue
            at = ring(12, 24, lean + 1.3 * i)
            if key == "manual":
                out["turrets"].append({"turret": gun, "at": at})
            elif crazy.strange and i < 2:
                out["vehicles"].append({"vehicle": str(rng.choice(sorted(Names(kit.data).vehicles))), "at": at})
            else:
                out["vehicles"].append({"vehicle": TOYS_TANK, "at": at})
            room -= 1
    if "jumps" in want:
        out["jumps"] = []
        for i, (x, z) in enumerate(start[:crazy.many + (SZ.N > 64)]):
            a = atan2(SZ.M - z, SZ.M - x)
            side = float(rng.choice([-.9, .9]))
            far = [round(x + 8 * cos(a + side)), round(z + 8 * sin(a + side))]
            to = ring(6, 10, 1.6) if SZ.N == 64 and not i else [round(x + 26 * cos(a - side / 3)), round(z + 26 * sin(a - side / 3))]
            out["jumps"].append({"from": far, "to": to})
    if "powerups" in want:
        names = [p for p in POWERS if p] if crazy.strange else PLAIN_POWERS
        spots = min((1 + (fold == 2)) * crazy.many * max(1, round(SZ.K / 2)), 12 // fold)
        out["powerups"] = [{"at": ring(12, 20, .5 + 1.5 * i), "drops": [str(v) for v in rng.choice(names, 3, replace=False)],
                            **({"every": round(60 / crazy.many)} if crazy.many > 1 else {})} for i in range(spots)]
    if "items" in want:
        toys = [str(v) for v in rng.choice(sorted(Names(kit.data).toys), 6, replace=False)] if crazy.strange else []
        out["items"] = [{"at": ring(8, 24, .4 + .6 * i), **({"item": toys[i % 6]} if toys else {})} for i in range(4 * crazy.many)]
    return out


def used(level):
    """the turrets of one of the game's levels: {(name, auto): how many}"""
    names = {k: (n, bool(a)) for n, pair in TURRETS.items() for a, k in enumerate(pair)}
    return Counter(names[t.kind] for t in level.turrets if t.kind in names)


__all__ = ["KINDS", "TURRETS", "PADS_IN", "able", "got", "launch_pads", "problems", "put", "random_ones", "there", "used"]
