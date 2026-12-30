"""A plan read from a file, checked before anything is built: whoever wrote it, a person or an AI, gets told in words
what is wrong. The format is in docs/LEVELGEN.md."""
import tb_toys

from .design import IDEAS
from .extras import POWERS, TURRETS
from .kit import WORLDS
from .objectives import GOALS, MOST_TEAMS
from . import size as SZ

KINDS = ("hill", "plateau", "hollow", "patch", "water")
SHAPES = ("round", "square", "blob", "ring", "way", "polygon", "outline")
KNOWN = {"name", "size", "goal", "world", "textures", "teams", "symmetry", "seed", "idea", "ground", "rim", "regions", "landmark",
         "bases", "crates", "points", "about", "pieces", "objects", "furniture", "flowers", "props",
         "turrets", "vehicles", "jumps", "powerups", "items", "pads", "toys", "pace", "buddies", "black", "worth"}


def _number(v, low, high, what):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not low <= v <= high:
        raise ValueError(f"plan: {what} must be a number from {low} to {high}, not {v!r}")
    return v


def _place(p, what, more=0):
    if not isinstance(p, (list, tuple)) or len(p) != 2 + more:
        raise ValueError(f"plan: {what} must be [x, z{', radius' * more}], not {p!r}")
    for v in p:
        _number(v, 0, SZ.N, what)


def _places(plan, key, least=0):
    v = plan.get(key, [])
    if not isinstance(v, list) or len(v) < least:
        raise ValueError(f"plan: {key} must be a list of at least {least} places")
    for p in v:
        _place(p, f"a place in {key}")


def _region(s, i):
    what = f"region {i + 1}"
    if not isinstance(s, dict) or s.get("kind") not in KINDS:
        raise ValueError(f"plan: {what} needs a kind: {', '.join(KINDS)}")
    shape = s.get("shape", "blob")
    if shape not in SHAPES:
        raise ValueError(f"plan: {what} has the shape {shape!r}: one of {', '.join(SHAPES)}")
    if shape == "way":
        if not isinstance(s.get("points"), list) or len(s["points"]) < 2:
            raise ValueError(f"plan: {what}, a way, needs at least 2 points")
        for p in s["points"]:
            _place(p, f"a point of {what}")
        _number(s.get("width", 3), 1, 20, f"the width of {what}")
    elif shape == "polygon":
        if not isinstance(s.get("points"), list) or len(s["points"]) < 3:
            raise ValueError(f"plan: {what}, a polygon, needs at least 3 points")
        for p in s["points"]:
            _place(p, f"a point of {what}")
    elif shape == "outline":
        _number(s.get("pick", 0), 0, 1, f"the pick of {what}")
    else:
        _place(s.get("at"), f"the middle (at) of {what}")
        size = s.get("size")
        if not isinstance(size, (list, tuple)) or len(size) != 2:
            raise ValueError(f"plan: {what} needs a size [width, depth]")
        for v in size:
            _number(v, 2, 90, f"the size of {what}")
        if shape == "ring":
            _number(s.get("hole"), 1, 88, f"the hole of {what}")
    for g in s.get("gaps", []):
        _place(g, f"a gap of {what}", 1)


def _things(plan, key, name, kind):
    """pieces and objects: each with what it is and where"""
    v = plan.get(key, [])
    if not isinstance(v, list) or len(v) > 80:
        raise ValueError(f"plan: {key} must be a list of at most 80")
    for i, t in enumerate(v):
        if not isinstance(t, dict) or not isinstance(t.get(name), kind) or isinstance(t.get(name), bool):
            raise ValueError(f"plan: {key} {i + 1} needs {name}, one of the list for this world, and at")
        _place(t.get("at"), f"the place (at) of {key} {i + 1}")
        if t.get("turn", 0) not in (0, 1, 2, 3):
            raise ValueError(f"plan: the turn of {key} {i + 1} must be 0, 1, 2 or 3 quarter turns")


def _special(plan):
    """turrets, vehicles, launch pads, power-ups and items (extras.py)"""
    _things(plan, "turrets", "turret", str)
    _things(plan, "vehicles", "vehicle", str)
    for t in plan.get("turrets", []):
        if t["turret"] not in TURRETS:
            raise ValueError(f"plan: there is no turret {t['turret']!r}: one of {', '.join(TURRETS)}")
    for key in ("jumps", "powerups", "items"):
        v = plan.get(key, [])
        if not isinstance(v, list) or len(v) > 12 or not all(isinstance(t, dict) for t in v):
            raise ValueError(f"plan: {key} must be a list of at most 12")
    for t in plan.get("jumps", []):
        _place(t.get("from"), "where a launch pad is (from)")
        _place(t.get("to"), "where a launch pad throws (to)")
    for t in plan.get("items", []):
        _place(t.get("at"), "the place (at) of an item")
    for t in plan.get("powerups", []):
        _place(t.get("at"), "the place (at) of a power-up")
        drops = t.get("drops")
        if not isinstance(drops, list) or not drops or not all(isinstance(v, str) and v in POWERS for v in drops):
            raise ValueError(f"plan: drops of a power-up are some of {', '.join(p for p in POWERS if p)}")
        for k, low in (("every", 15), ("start", 0)):
            _number(t.get(k, 60), low, 900, f"the {k} of a power-up, seconds,")


def check(plan):
    """the plan with what it leaves out filled in; ValueError says what is wrong"""
    if not isinstance(plan, dict):
        raise ValueError("plan: not a JSON object")
    odd = sorted(set(plan) - KNOWN)
    if odd:
        raise ValueError(f"plan: unknown {', '.join(odd)}; it can have {', '.join(sorted(KNOWN))}")
    plan = {"goal": "deathmatch", "teams": 4, "symmetry": 2, "seed": 0, **plan}
    if plan.get("world") not in [w.name for w in WORLDS]:
        raise ValueError(f"plan: world must be one of {', '.join(w.name for w in WORLDS)}")
    if plan.get("size", 64) not in SZ.SIZES:
        raise ValueError(f"plan: size, the map's side in tiles, is one of {', '.join(map(str, SZ.SIZES))} (the game's maps are 64)")
    SZ.set(plan.get("size", 64))            # the places below are checked against it
    if plan["goal"] not in GOALS:
        raise ValueError(f"plan: goal must be one of {', '.join(GOALS)}")
    most = MOST_TEAMS[plan["goal"]]
    if plan["teams"] not in range(2, most + 1):
        raise ValueError(f"plan: teams must be 2 to {most} in {plan['goal']}")
    if plan["symmetry"] not in (1, 2, 4):
        raise ValueError("plan: symmetry must be 1 (none), 2 (half turn) or 4 (quarter turns)")
    if plan.get("pads", 2) not in (2, 3) or plan.get("pads") == 3 and plan["goal"] == "bombball":
        raise ValueError("plan: pads must be 2 or 3, crates wide, and 2 in bombball, which has no crates")
    if plan.get("toys") is not None and not tb_toys.valid_pairs(plan["toys"]):
        raise ValueError("plan: toys must be 6 pairs of toys' numbers, what each pile of crates builds")
    _number(plan.get("pace", 1), .3, 5, "pace, times the wait between crates,")
    _number(plan.get("buddies", 4), 4, 12, "buddies, the most a team has,")
    _number(plan.get("worth", 1), 1, 5, "worth, the points of the flag in the middle,")
    if plan.get("black"):
        _number(plan["black"], 30, 600, "black, the seconds between two black crates,")
        if plan["goal"] == "bombball":
            raise ValueError("plan: no black crates in bombball, which has no crates")
    if plan.get("idea") and plan["idea"] not in IDEAS:
        raise ValueError(f"plan: idea must be one of {', '.join(IDEAS)}")
    _number(plan["seed"], 0, 2 ** 31, "seed")
    if not isinstance(plan.get("regions", []), list):
        raise ValueError("plan: regions must be a list")
    for i, s in enumerate(plan.get("regions", [])):
        _region(s, i)
    _places(plan, "bases", 1)
    _places(plan, "crates")
    _places(plan, "points")
    _things(plan, "pieces", "piece", int)
    _things(plan, "objects", "object", str)
    _special(plan)
    if len(plan["bases"]) * plan["symmetry"] != plan["teams"]:
        raise ValueError(f"plan: {len(plan['bases'])} bases with symmetry {plan['symmetry']} make "
                         f"{len(plan['bases']) * plan['symmetry']} teams, not {plan['teams']}")
    if plan["goal"] != "bombball" and not plan.get("crates"):
        raise ValueError("plan: crates needs at least one place")
    if plan["goal"] == "domination" and not plan.get("points"):
        raise ValueError("plan: Domination needs points, the flags to take")
    rim = plan.get("rim")
    if rim:
        if not isinstance(rim, dict):
            raise ValueError('plan: rim must be like {"depth": 4}')
        _number(rim.get("depth", 4), 1, 12, "the rim's depth")
        for g in rim.get("gaps", []):
            _place(g, "a gap of the rim", 1)
    for key, high in (("furniture", .6), ("flowers", .3), ("props", 80), ("ground", 5)):
        _number(plan.get(key, 0), 0, high, key)
    return plan
