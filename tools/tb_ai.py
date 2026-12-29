"""The level designer's desk for an AI: what it can look at and do to invent a map (docs/AI.md). The same commands serve
an AI app connected from outside (tb_mcp.py) and the box in the editor with the player's own key (tb_aichat.py).

The AI decides everything about the map and writes it as a plan (docs/LEVELGEN.md); tools/levelgen draws it with the
world's own pictures, says what is wrong with it and shows it from above, so the AI looks at it and corrects it. The
maps it tries are kept in DATA/ai-maps/ (the player's computer: they hold the disc's data).
"""
import base64
import hashlib
import io
import json
import os
import random
import re
import secrets
import shutil
import sys
import threading
import time

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tb_paths import DATA, PORT_MAPS  # noqa: E402

BIND = os.path.join(DATA, "dat_estratto", "bind")
SHELF = os.path.join(DATA, "ai-maps")
SPECIAL = os.path.join(DATA, "ai-specials.json")     # the player's ticks: which special things to use
KEEP = 60            # tried maps kept on the shelf
TRIES = 8            # drawings of one plan to choose from
LOCK = threading.Lock()   # one map is drawn at a time

GUIDE = """You are the designer of a new battle map for the 1999 PlayStation game Team Buddies. The idea, the layout and \
every choice are yours: invent something with a character of its own (a place, a story, a tactical idea) that still looks \
as if the game's makers had drawn it. The commands draw what you write; they do not design for you.

How to work
1. start_level: the world's look (some of the game's own maps, the numbered pieces), what the player's maps are already about.
2. Decide the idea in a sentence: what is this place, where do teams meet, what is worth fighting for, what makes a route \
risky. Do not repeat an earlier map or a stock layout (a ring around a square) unless asked.
3. draw_level with a full plan. Then LOOK at the picture as a critic: does it read as the idea? Is it balanced, are there \
empty stretches, is something cut off, is it like the game's maps beside it?
4. change_level until you would be proud of it: usually 2 to 4 rounds. Fix every problem listed. Look closer when unsure.
5. save_level, then tell the player in a few plain sentences what the map is and how it plays. No jargon, no JSON.

What a battle is: 2 or 4 teams of small soldiers, up to 12 when the player asks for more. Crates fall in crate zones; a team carries them to its base (the pad), \
stacks them and gets weapons, buddies, vehicles. The better armed team wins, so crate zones are what teams fight over.

The game's own habits, measured on its 45 maps
- 64 x 64 tiles. Places are [x, z]: x to the east, z to the south, the middle is [32, 32]. A buddy is about half a tile.
- Fair: the map is the same after a half turn (symmetry 2) or a quarter turn (4). You write one half or quarter; the \
copies are made. With symmetry 2, two bases make four teams, three make six, six make twelve.
- Bases are level, near corners or sides, 20 to 46 tiles apart on foot; behind each its house and flag (put there for you).
- One contested crate zone in or near the middle and one or two nearer each team.
- Ways are at least 4 tiles wide, and there are two or three into any important place. Hills nobody can climb are thin \
(4 to 9 tiles across): they guide, hide and divide, never fill. Plateaus (climbable) give height; water slows and exposes.
- The border is closed by scalloped hills or left as open ground; big empty flats are rare: every screen has a landmark, \
a bed of flowers, a pond, a wall.
- Two to four turrets a buddy climbs on to fire, on small raised plinths that look over a crate zone or a crossing: they \
give a place to fight for besides the crates. Special things (below) give a map its own way to play: build the idea around \
one or two of them, and place all of them with a reason.
- 45 degree corners, not circles or stairs. Few kinds of things, repeated, rather than one of everything.
"""

PLAN = """The plan, JSON:
name; about (your idea, a sentence); world; goal deathmatch | domination | capture | bombball; teams 2 to 12 in deathmatch and domination, 2 to 4 in capture and bombball (2 or 4 unless the player asks for another \
number; more than 4 need bases along the sides too, 14 tiles or more apart on foot, and crates for each; more than 8 a map larger than 64: its size is the player's to choose, "Map size" in the level editor's Create with AI, so \
ask for it and wait); symmetry 2 | \
4 | 1; bases [[x, z]] (those you write times symmetry = teams; at least 8 from the sides); crates [[x, z]] (crate zones; \
the one in the middle of the map is the contested one with blue crates; none in bombball); points [[x, z]] (domination's flags).
rim {"depth": 1-12, "steps": 0 | 1, "gaps": [[x, z, radius]]} closes the border with hills; leave it out for none.
regions, drawn in order, each on what is there: {"kind", "shape", ...}
  kind: hill (cannot be climbed) | plateau (a step up, climbable) | hollow (a step down) | patch (another ground, no rise) \
| water (lava in space). start_level says which this world has and their edges ("edge": number, optional).
  shape: round | square | blob with "at" [x, z] and "size" [width, depth]; ring also with "hole" (diameter) and "gaps" \
[[x, z, radius]]; way with "points" and "width" (rivers, walls, roads); polygon with "points" (any outline: the freest).
  A region on a plateau or patch stands on it. Copies are made by the symmetry.
pieces [{"piece": number, "at": [x, z] its middle, "turn": 0-3}]: the numbered pieces of start_level, where you want them.
objects [{"object": name, "at": [x, z], "turn": 0-3}]: single trees, rocks... of the list.
furniture 0-.3, flowers 0-.1, props 0-60: how much more is strewn at random after yours: pieces, ground pictures, trees \
and rocks. Lower them the more you place yourself.
turrets [{"turret": cannon | gatling | homing | flame | ice | laser | fourpack | deathray, "at": [x, z], "auto": true | \
false, "stand": true | false, "turn": 0-3 (north, east, south, west; without: chosen)}]. auto false: a buddy climbs on and \
fires it. auto true: fires by itself at whoever is not of the nearest base's team: a guard for that base, 6 to 10 tiles \
from it, never within 14 of an enemy's. stand: on a small plinth (default true).
vehicles [{"vehicle": name, "at": [x, z], "turn": 0-3}]: waiting there, for whoever comes first. \
At most 4 different turrets and vehicles on a map and 12 in all, copies included.
jumps [{"from": [x, z], "to": [x, z], "back": true | false}]: a launch pad that throws whoever steps on it to another \
place, 6 to 45 tiles away: over water, onto a height nobody can walk up, into the fight. back: a pad there as well. It needs \
8 x 8 free, level tiles. A place reached only by launch pad is fine for a prize, not for a base.
powerups [{"at": [x, z], "drops": [names], "every": seconds, "start": seconds}]: a power-up falls there again and again, \
one of drops at random. Risky or far places deserve the better ones.
items [{"at": [x, z], "item": name}]: only in bombball, what lies on the ground when the match starts; without item, what \
this battle's crates build.
pads 2 | 3: how many crates wide every team's pad is. 2 is the game's. 3 lets teams also stack piles of 3 to 18 crates, \
which build six more toys, the largest ones worth a long wait: give such a map more crates (a zone more near each team, or \
one more to fight for), room around the bases (8 level tiles) and ways to raid an enemy who is busy stacking. Not in bombball.
textures: the number start_level gives, when it gives one.
landmark true: a large piece of the game's in the middle (default false here). ground 0 | 1: the world's most used or \
second ground. seed: another number, the strewn things elsewhere."""


BIG = """
THIS MAP IS BIG: {n} x {n} tiles, about {k:.1f} times the ground of one of the game's maps. The measures above stay as \
they are: a hill is still 4 to 9 tiles across, a way 4 to 8 wide, a plateau or a pond rarely more than 14. A big map has \
MORE things, never larger ones: stretching one design over it leaves the player in an empty field.
- Think of it as {d} districts, each about 30 tiles across and each its own small place with a name in your head (a \
farmyard, a ford, a quarry, a walled garden): its own regions, a point of interest, something to take. Write the plan \
district by district. The middle is a district like the others, the richest one: several small things around the \
contested crates, not one large flat square.
- About {r0} to {r1} regions in all, copies by the symmetry included, and pieces and objects by name in the gaps. Nowhere \
should 12 tiles pass without a wall, a pond, a step, a building, a group of trees or a bed of flowers: check the picture \
for empty stretches, and look closer at the middle and between the bases.
- Crate zones: the contested one, one or two by each base, and one in every district between two teams: about {z0} to \
{z1} in all. A team should never have to walk 30 tiles to find crates.
- With 2 or 4 teams, bases can be {far0} to {far1} tiles apart, a long walk. Give every team a vehicle by its base and a launch pad or \
two that throw towards the middle or over an obstacle, and put power-ups and turrets along the ways, so the walk is a choice of \
routes with something on each. Up to {most} turrets and vehicles in all, or crates could build no vehicle, and still at most 4 kinds.
- With more teams, spread the bases evenly along all four sides: 12 of them are about {near} tiles apart. A crate zone between every two \
neighbours serves both. There are not turrets and vehicles enough for one each: put them where two or more teams can get to them alike.
- furniture, flowers and props mean the same share as on the game's maps (the numbers are per 64 x 64 tiles): keep them \
as high as you would there, .15 to .25, .04 to .06 and 30 to 50, on top of what you place yourself."""
SIZES = {64: "as the game's", 96: "large", 120: "huge"}     # what the player can ask for (the PC port's bigger maps)


def placed(n):
    """how many turrets and vehicles the designer may put on a map n tiles a side"""
    from levelgen import extras
    return min(round(extras.MOST * n * n / 4096), extras.ROOM - extras.FREE)


def guide(n=64):
    """what the designer is told, for a map n tiles a side"""
    if n == 64:
        return GUIDE
    k = n * n / 4096
    g = GUIDE.replace("The game's own habits, measured on its 45 maps\n- 64 x 64 tiles. Places are [x, z]: x to the east, z to the "
                      "south, the middle is [32, 32].",
                      f"The game's own habits, measured on its 45 maps of 64 x 64 tiles\n- This map: {n} x {n} tiles. Places are "
                      f"[x, z]: x to the east, z to the south, the middle is [{n // 2}, {n // 2}].")
    g = g.replace("Bases are level, near corners or sides, 20 to 46 tiles apart on foot;",
                  "Bases are level, near corners or sides (in the game 20 to 46 tiles apart on foot; here see below);")
    assert g != GUIDE
    return g + BIG.format(n=n, k=k, d=round(k * 2.3), r0=round(8 * k), r1=round(16 * k), z0=round(3.5 * k), z1=round(5 * k),
                          most=placed(n), far0=round(n * .5), far1=round(n * .75),
                          near=round((n - 28) / 3))


PLACE = {"type": "array", "items": {"type": "number"}, "minItems": 2, "maxItems": 3}
PLAN_SCHEMA = {
    "type": "object", "description": PLAN,
    "properties": {
        "name": {"type": "string"}, "about": {"type": "string"},
        "world": {"type": "string", "enum": ["park", "farm", "desert", "woods", "snow", "jungle", "temple", "space"]},
        "goal": {"type": "string", "enum": ["deathmatch", "domination", "capture", "bombball"]},
        "teams": {"type": "integer"}, "symmetry": {"type": "integer"}, "seed": {"type": "integer"}, "ground": {"type": "integer"},
        "rim": {"type": "object"}, "regions": {"type": "array", "items": {"type": "object"}},
        "bases": {"type": "array", "items": PLACE}, "crates": {"type": "array", "items": PLACE}, "points": {"type": "array", "items": PLACE},
        "pieces": {"type": "array", "items": {"type": "object"}}, "objects": {"type": "array", "items": {"type": "object"}},
        **{k: {"type": "array", "items": {"type": "object"}} for k in ("turrets", "vehicles", "jumps", "powerups", "items")},
        "textures": {"type": "integer"}, "pads": {"type": "integer", "enum": [2, 3]},
        "landmark": {"type": "boolean"}, "furniture": {"type": "number"}, "flowers": {"type": "number"}, "props": {"type": "integer"},
    },
    "required": ["name", "about", "world", "bases"],
}


def _tool(name, title, text, props=None, need=(), reads=False):
    return {"name": name, "title": title, "description": text, "reads": reads,
            "input_schema": {"type": "object", "properties": props or {}, "required": list(need)}}


DRAFT = {"type": "string", "description": "the map's code, as draw_level gave it"}
TOOLS = [
    _tool("start_level", "Look at the world", "Call this first for every new map. Gives how to design one, the world's "
          "materials and numbered pieces with pictures, two of the game's own maps of that world to learn its look, what "
          "earlier maps were about (invent something else) and the map open in the editor. Leave world out to be given one.",
          {"world": PLAN_SCHEMA["properties"]["world"], "goal": PLAN_SCHEMA["properties"]["goal"]}, reads=True),
    _tool("draw_level", "Draw a map", "Draws a new map from your plan and shows it from above, with coordinates, and beside "
          "it where one can walk. Says what is wrong and what did not fit. Look at the picture, then correct with change_level.",
          {"plan": PLAN_SCHEMA}, ["plan"]),
    _tool("change_level", "Change a map", "Changes a map drawn before and shows it again. Give only the plan's keys that "
          "change, each with its whole new value (null takes a key out); the rest stays.",
          {"map": DRAFT, "changes": {"type": "object", "description": "keys of the plan"}}, ["map", "changes"]),
    _tool("look_closer", "Look closer", "A larger picture of a part of a map: at is its middle, size its width in tiles.",
          {"map": DRAFT, "at": PLACE, "size": {"type": "number", "minimum": 8, "maximum": 40}}, ["map", "at"], reads=True),
    _tool("read_level", "Read a map's plan", "The plan and the picture of a map made here before, to go on with it. Without "
          "a code: the map open in the editor, if it was made here.", {"map": DRAFT}, reads=True),
    _tool("save_level", "Give the map to the player", "Puts the finished map where the player has it. where \"editor\": in "
          "the level editor, in place of the map open there (the player can go back to it); where \"new\": a new map in the "
          "game's Maps page, touching no other. Without where: the editor when it is open, else new. When the open map is "
          "the player's own work and they did not ask to replace it, use new. A map with problems is not taken.",
          {"map": DRAFT, "where": {"type": "string", "enum": ["editor", "new"]}}, ["map"]),
]


class Problem(Exception):
    """something the AI can put right, in words"""


def text(s):
    return {"type": "text", "text": s}


def picture(im, quality=86):
    b = io.BytesIO()
    im.convert("RGB").save(b, "JPEG", quality=quality)
    return {"type": "image", "data": base64.b64encode(b.getvalue()).decode(), "mime": "image/jpeg"}


# ------------------------------------------------------------- the shelf --
def folder(code):
    if not re.fullmatch(r"[0-9a-f]{8}", str(code)):
        raise Problem(f"no map {code!r}: use the code draw_level gave")
    return os.path.join(SHELF, code)


def info(code):
    try:
        with open(os.path.join(folder(code), "info.json"), encoding="utf-8") as f:
            return json.load(f)
    except (OSError, ValueError):
        raise Problem(f"the map {code} is not here any more: draw it again") from None


def shelf():
    """every map kept: [(code, info)], the newest first"""
    out = []
    for c in os.listdir(SHELF) if os.path.isdir(SHELF) else []:
        if re.fullmatch(r"[0-9a-f]{8}", c):
            try:
                out.append((c, info(c)))
            except Problem:
                pass
    return sorted(out, key=lambda t: -t[1].get("at", 0))


def _json(path, value=None):
    """reads a JSON file of the shelf ({} none), or writes it"""
    if value is None:
        try:
            with open(path, encoding="utf-8") as f:
                return json.load(f)
        except (OSError, ValueError):
            return {}
    os.makedirs(os.path.dirname(path), exist_ok=True)
    with open(path + ".new", "w", encoding="utf-8") as f:
        json.dump(value, f, ensure_ascii=False, indent=1)
    os.replace(path + ".new", path)
    return value


MADE = os.path.join(SHELF, "given.json")    # a custom map's id: the code of the map it was given


def size_wanted():
    """the side of the maps the player asked for, in tiles: 64 until told otherwise"""
    n = _json(SPECIAL).get("size", 64)
    return n if n in SIZES else 64


def graphics_wanted():
    """the graphics of a map that is made with no map open in the editor: the player's last choice there"""
    return "hd" if _json(SPECIAL).get("graphics") == "hd" else "sd"


def wanted():
    """the player's ticks: {kind of special thing: use it or not}, until told otherwise all of them but the larger pads"""
    from levelgen.extras import ASKED, KINDS
    kept = _json(SPECIAL)
    return {k: bool(kept.get(k, k not in ASKED)) for k in KINDS}


def want(ticks):
    """keeps the player's ticks"""
    n = ticks.get("size", size_wanted())
    _json(SPECIAL, {**{k: bool(ticks.get(k, v)) for k, v in wanted().items()}, "size": n if n in SIZES else 64,
                    "graphics": ticks.get("graphics", graphics_wanted())})


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "map"


# --------------------------------------------------------------- drawing --
def _levelgen():
    if not os.path.isdir(BIND):
        raise Problem("the disc's levels are not ready: open the level editor once from the launcher, then try again")
    from levelgen import build, look, make, plans, save
    return build, look, make, plans, save


def keep(canvas, kit, plan, notes, bad, now, author="", ident=""):
    """a drawn map onto the shelf; its code"""
    _, _, _, _, save = _levelgen()
    code = secrets.token_hex(4)
    path = folder(code)
    os.makedirs(path, exist_ok=True)
    name = plan.get("name") or "New map"
    if not bad:
        save.package(canvas, kit, os.path.join(path, "map.tbmap"), name, author or "unknown",
                     ident or f"ai.{slug(name)}", plan.get("about", ""), plan["goal"])
    im = save.preview(canvas, kit, save.dots(plan.get("size", 64))).convert("RGB")
    im.save(os.path.join(path, "large.jpg"), quality=88)
    im.resize((512, 512)).save(os.path.join(path, "small.jpg"), quality=88)
    _json(os.path.join(path, "info.json"), {"plan": plan, "bad": bad, "notes": notes, "at": time.time(), "name": name,
                                            "enemy": [round(v, 1) for v in now["enemy"] if v != float("inf")]})
    in_use = {v.get("code") for v in _json(MADE).values()}
    for old, _ in shelf()[KEEP:]:
        if old not in in_use:
            shutil.rmtree(folder(old), ignore_errors=True)
    return code


def _draw(plan, tries=TRIES):
    build, look, make, plans, _ = _levelgen()
    plan = {"landmark": False, "furniture": .12, "flowers": .04, "props": 16, **{k: v for k, v in plan.items() if v is not None}}
    plan["name"] = str(plan.get("name") or "New map")[:40]
    plan["about"] = str(plan.get("about") or "")[:300]
    plan.pop("idea", None)
    plan["size"] = plan.pop("_size", None) or size_wanted()     # the player's choice, not the designer's
    try:
        plan = plans.check(plan)
        if not plan.get("textures"):
            from levelgen.extras import PADS_IN
            plan["textures"] = PADS_IN.get(plan["world"], 0) if plan.get("jumps") and plan["goal"] in ("deathmatch", "domination") else 0
        with LOCK:
            kit = make.kit_for(BIND, plan["world"], plan.get("textures", 0), goal=plan["goal"])
            b, _, measures, bad = make.from_plan(kit, plan, tries)
    except (ValueError, TypeError, AttributeError) as x:
        raise Problem(str(x)) from None
    except build.Failed as x:
        raise Problem(f"this plan cannot be drawn: {x}") from None
    plan = dict(plan, seed=b.plan["seed"])
    from levelgen import extras
    lacks = [k for k, on in wanted().items() if on and k in extras.able(kit, plan["goal"]) - extras.got(b.canvas)]
    measures["lacks"] = [extras.KINDS[k] for k in lacks]
    from levelgen import check
    measures["empty"] = check.empty(b.canvas)
    code = keep(b.canvas, kit, plan, b.notes, bad, measures["play"])
    return code, plan, bad, b.notes, look.of_canvas(b.canvas, kit), measures


def _said(code, plan, bad, notes, im, measures):
    now = measures["play"]
    far = [f"{v:.0f}" for v in now["enemy"]]
    near = [f"{v:.0f}" for v in now["crates"]] if plan["goal"] != "bombball" else []
    s = [f"Map {code}: {plan['name']}, seed {plan['seed']}."]
    s.append("PROBLEMS, to be fixed before it can be saved: " + "; ".join(bad) + "." if bad else "It can be played: every base, crate zone and flag is reached, and it is fair.")
    if notes:
        s.append("Did not fit: " + "; ".join(sorted(set(notes))) + ".")
    s.append(f"On foot, tiles from each base to its nearest enemy: {', '.join(far)}" + (f"; to its nearest crates: {', '.join(near)}." if near else "."))
    style = measures["style"]
    s.append(f"Plain ground {style['plain']:.0%}, too steep to walk {style['blocked']:.0%}.")
    if measures.get("empty"):
        s.append("EMPTY STRETCHES, plain level ground with nothing on it, to be filled with something small (a wall, a pond, a "
                 "step, a piece, trees, a turret, crates): "
                 + "; ".join(f"{n} x {n} tiles around [{x:.0f}, {z:.0f}]" for x, z, n in measures["empty"]) + ".")
    if measures["lacks"]:
        s.append("The player would like these too, and the map has none: " + "; ".join(measures["lacks"]) + ".")
    s.append("Letters: T a turret to climb on, A one that fires by itself, V a vehicle, J a launch pad and L where it throws, P a power-up, I an item.")
    s.append("Left: from above; the squares are the bases in team colours, pink frames crate zones, orange dots houses, white "
             "flags, light blue dots objects, red rings flags to take. Right: brighter is higher, dark red is where nobody walks.")
    return [text("\n".join(s)), picture(im)]


def _special_words(kit, goal):
    """what the AI is told of special things: the player's ticks, the names, what this world has"""
    from levelgen import extras
    from levelgen.objectives import level_for
    ticks, able = wanted(), extras.able(kit, goal)
    s = []
    if kit.entry != level_for(kit.world, goal):
        s.append(f'Write "textures": {kit.entry} in the plan: the edges and pieces below are of that look, the one with launch pads.')
    use = [t for k, t in extras.KINDS.items() if ticks[k] and k in able]
    leave = [t for k, t in extras.KINDS.items() if not ticks[k]]
    s.append("Special things the player ticked, to be on the map: " + ("; ".join(use) or "none") + ".")
    if leave:
        s.append("Not ticked, so leave them out unless the player's own words ask for them: " + "; ".join(leave) + ".")
    if ticks["jumps"] and "jumps" not in able:
        s.append("This look has no launch pads: do not plan any.")
    s.append("Turrets of this world's own maps: " + ", ".join(extras.USUAL[kit.world.name]) + ".")
    names = extras.Names(kit.data)
    s.append(f"Vehicles: {extras.TOYS_TANK} (the vehicle this battle's crates build), " + ", ".join(sorted(names.vehicles)) + ".")
    s.append("Power-ups: " + ", ".join(p for p in extras.POWERS if p) + ".")
    if goal == "bombball":
        s.append("Items: " + ", ".join(sorted(names.toys)) + ".")
    return s


def start_level(desk, world="", goal=""):
    _, look, make, plans, _ = _levelgen()
    from levelgen import build
    from levelgen.kit import WORLDS
    from levelgen.objectives import GOALS, level_for
    names = [w.name for w in WORLDS]
    goal = goal or "deathmatch"
    if goal not in GOALS or world and world not in names:
        raise Problem(f"world is one of {', '.join(names)}; goal one of {', '.join(GOALS)}")
    chosen = not world
    earlier = shelf()
    if chosen:                                   # one the last maps were not in
        able = [w.name for w in WORLDS if level_for(w, goal)]
        last = [i["plan"]["world"] for _, i in earlier[:12]]
        fresh = [w for w in able if w not in last[:4]] or able
        world = random.SystemRandom().choice(fresh)
    try:
        with LOCK:
            kit = make.kit_for(BIND, world, goal=goal, jumps=wanted()["jumps"])
            desk_builder = build.Builder(kit, {})
            usable = look.useful(kit, desk_builder.usable)
            pages = look.sheet(kit, usable)
    except ValueError as x:
        raise Problem(str(x)) from None
    b = desk_builder
    side = size_wanted()
    s = [guide(side), PLAN.replace("and 12 in all", f"and {placed(side)} in all"), "", f"World: {world}" + (" (chosen for you; another is fine)" if chosen else "") + f", goal: {goal}."]
    for kind in plans.KINDS:
        edges = b.bands(kind, b.main[0])
        s.append(f"- {kind}: " + ("; ".join(f"edge {i}, {e.rise} {'up' if side == 'high' else 'down'}" if e.rise else f"edge {i}, level"
                                            for i, (e, side, _) in enumerate(edges)) if edges else
                                  "not on this world's main ground (it may be on a patch or plateau of it)"))
    s += _special_words(kit, goal)
    s.append("Heights: 16 or more cannot be walked up; a buddy is about 10 high.")
    models = {}
    for (m, *_), n in b.models(""):
        if not m.lower().startswith(("bse", "base_flag", "goal")):
            models[m] = models.get(m, 0) + n
    s.append("Objects, with how often the game uses them here: " + ", ".join(f"{m} {n}" for m, n in sorted(models.items(), key=lambda t: -t[1])) + ".")
    rows = []
    for i in (i for _, ids in pages for i in sorted(ids)):
        p = kit.pieces[i]
        h, w = p.size
        what = "a picture on the ground" if p.flat else f"{p.top} up" if p.top > 0 else f"{-p.low} down"
        on = "" if p.ground == b.main[0] else ", only on the other ground"
        things = sorted({q.model for q in p.piece.props})
        rows.append(f"{i}: {w} x {h}, {what}{on}" + (f", with {', '.join(things)}" if things else ""))
    s.append("Pieces (width x depth): " + "; ".join(rows) + ".")
    about = [f"{i['name']} ({i['plan']['world']}): {i['plan'].get('about', '')}" for _, i in earlier]
    about = list(dict.fromkeys(about))[:20]
    if about:
        s.append("Maps made before, not to be repeated:\n" + "\n".join("- " + a for a in about))
    s.append(desk.open_words())
    out = [text("\n".join(s))]
    for im, _ in pages:
        out += [text("The pieces, by number:"), picture(im)]
    battle = [lv for lv in kit.siblings if len(lv.pads) >= 2]
    first = [lv for lv in battle if lv is kit.level] or battle[:1]
    rest = [lv for lv in battle if lv is not first[0]]
    for lv in first + random.SystemRandom().sample(rest, min(1, len(rest))):
        out += [text("One of the game's own maps of this world, to learn its look and scale from (do not copy it):"), picture(look.of_level(lv))]
    return out


def draw_level(desk, plan=None):
    return _said(*_draw(_object(plan, "plan")))


def _object(v, what):
    if isinstance(v, str):                      # some AI apps hand an object over as its text
        try:
            v = json.loads(v)
        except ValueError:
            raise Problem(f"{what} is not valid JSON") from None
    if not isinstance(v, dict):
        raise Problem(f"{what} must be a JSON object")
    return v


def change_level(desk, map="", changes=None):  # noqa: A002 - the AI's own word for it
    plan = dict(info(map)["plan"])
    plan.update(_object(changes, "changes"))
    plan["_size"] = info(map)["plan"].get("size", 64)       # a map keeps its size
    return _said(*_draw(plan))


def look_closer(desk, map="", at=None, size=20):  # noqa: A002
    from PIL import Image, ImageDraw
    N = info(map)["plan"].get("size", 64)
    try:
        size = min(max(float(size), 8), 40)
        x, z = (min(max(float(v), size / 2), N - size / 2) for v in (at or (N / 2, N / 2))[:2])
    except (TypeError, ValueError):
        raise Problem("at must be [x, z]") from None
    im = Image.open(os.path.join(folder(map), "large.jpg"))
    k = im.width / N
    x0, z0 = x - size / 2, z - size / 2
    im = im.crop((round(x0 * k), round(z0 * k), round((x0 + size) * k), round((z0 + size) * k))).resize((832, 832), Image.BICUBIC)
    pen = ImageDraw.Draw(im)
    for t in range(0, N + 1, 4):
        for low, put in ((x0, lambda p, t=t: pen.text((p + 2, 2), str(t), fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0))),
                         (z0, lambda p, t=t: pen.text((2, p + 2), str(t), fill=(255, 255, 255), stroke_width=2, stroke_fill=(0, 0, 0)))):
            if low <= t < low + size:
                put((t - low) * 832 / size)
    return [text(f"Map {map} around {x:g}, {z:g}: {size:g} tiles across, coordinates every 4."), picture(im)]


def read_level(desk, map=""):  # noqa: A002
    from PIL import Image
    note = ""
    if not map:
        now = desk.open_map()
        map, note = desk.made_here(now) if now else ("", "")
        if not map:
            raise Problem("the map open in the editor was not made here, so it has no plan: draw a new one" if now else "no map is open in the editor")
    i = info(map)
    im = Image.open(os.path.join(folder(map), "large.jpg")).resize((832, 832))
    from levelgen.look import ruled
    return [text(f"Map {map}.{note}\n" + json.dumps(i["plan"], ensure_ascii=False)), picture(ruled(im, 13))]


def save_level(desk, map="", where=""):  # noqa: A002
    i = info(map)
    if i["bad"]:
        raise Problem("this map is not saved, it has problems: " + "; ".join(i["bad"]))
    if where not in ("", "editor", "new"):
        raise Problem("where is editor or new")
    if where != "new" and desk.open_map():
        return [text(desk.put_in_editor(map))]
    if where == "editor":
        raise Problem("the level editor is not open: use where \"new\", or ask the player to open it from the launcher's Maps page")
    return [text(new_map(map))]


COMMANDS = {f.__name__: f for f in (start_level, draw_level, change_level, look_closer, read_level, save_level)}


def package_as(code, out, ident="", name="", author="", graphics=""):
    """the map's package under another id, name or author, for other graphics"""
    import zipfile
    src = os.path.join(folder(code), "map.tbmap")
    if not os.path.exists(src):
        raise Problem(f"the map {code} has no finished drawing")
    with zipfile.ZipFile(src) as z, zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as o:
        man = json.loads(z.read("manifest.json"))
        man.update({k: v for k, v in (("id", ident), ("name", name), ("author", author), ("graphics", graphics)) if v})
        o.writestr("manifest.json", json.dumps(man, indent=2, ensure_ascii=False))
        for n in z.namelist():
            if n != "manifest.json":
                o.writestr(n, z.read(n))
    return man


def level_mark(files):
    """what tells whether a map was changed after it was given: its ground and places. files: {name: bytes}"""
    h = hashlib.sha256()
    for end in (".PLD", ".PND"):
        for n in sorted(files):
            if n.upper().endswith(end):
                h.update(files[n])
    return h.hexdigest()[:16]


def package_mark(path):
    import tb_tbmap
    with tb_tbmap.open_package(path) as z:
        return level_mark({n: z.read(n) for n in z.namelist()})


def given(ident, code, mark):
    """remembers which drawing a custom map was given"""
    _json(MADE, {**_json(MADE), ident: {"code": code, "mark": mark}})


def new_map(code):
    """the map as a new one in the game's maps folder"""
    import tb_tbmap
    if not PORT_MAPS:
        raise Problem("there is no maps folder here: the command must run from the launcher's level editor")
    os.makedirs(PORT_MAPS, exist_ok=True)
    name = info(code)["name"]
    ident = tb_tbmap.free_id("ai." + slug(name), PORT_MAPS)
    man = package_as(code, os.path.join(PORT_MAPS, ident + ".tbmap"), ident, graphics=graphics_wanted())
    given(ident, code, package_mark(os.path.join(PORT_MAPS, ident + ".tbmap")))
    return f"Saved: \"{man['name']}\" is a new map on the launcher's Maps page, ready to play or to open with Edit."


class Desk:
    """Where the commands run and what they know of the open editor: here none (tb_mcp.py, the editor have their own)"""

    def open_map(self):
        """the map open in the editor: {"id", "name", ...}, None when there is none"""
        return None

    def put_in_editor(self, code):
        raise Problem("the level editor is not open")

    @staticmethod
    def made_here(now):
        """(code, a note) of the open map's plan, ("", "") when it was not made here"""
        was = _json(MADE).get(now.get("id", ""), {})
        code = was.get("code", "")
        if not code or not os.path.exists(os.path.join(SHELF, code, "info.json")):
            return "", ""
        if now.get("mark") == was.get("mark"):
            return code, ""
        return code, (" The player has changed the map by hand since: those changes are not in this plan and are lost when "
                      "a new drawing takes its place. Say so to the player before.")

    def open_words(self):
        now = self.open_map()
        if not now:
            return "The level editor is not open: a saved map goes to the launcher's Maps page."
        code, note = self.made_here(now)
        return f"Open in the level editor: \"{now.get('name', '')}\"" + (f", made here as map {code} (read_level gives its plan).{note}" if code else ", not made by you.")

    def call(self, name, args):
        """(content, failed): what a command answers, as [{"type": "text" | "image", ...}]"""
        f = COMMANDS.get(name)
        if not f:
            return [text(f"no command {name}")], True
        known = next(t for t in TOOLS if t["name"] == name)["input_schema"]["properties"]
        args = args if isinstance(args, dict) else {}
        odd = sorted(set(args) - set(known))
        if odd:
            return [text(f"{name} does not take {', '.join(odd)}; it takes {', '.join(known) or 'nothing'}")], True
        try:
            return f(self, **{k: v for k, v in args.items() if v is not None}), False
        except Problem as x:
            return [text(str(x))], True
        except TypeError as x:
            if "argument" not in str(x):
                raise
            return [text(f"{name}: {x}")], True


def at_random(world="", goal="deathmatch", teams=4):
    """a map without any AI: the generator's own layouts, for who has no AI at hand, with the special things ticked; its code"""
    _, _, make, _, _ = _levelgen()
    from levelgen.design import MOST_TEAMS
    if goal not in MOST_TEAMS or teams not in (2, 4, 6) or teams > MOST_TEAMS[goal]:
        raise Problem("A random map is for 2, 4 or 6 teams, in Capture and Bomb Ball for 2 or 4.")
    seed = secrets.randbelow(1 << 20)
    with LOCK:
        special = [k for k, on in wanted().items() if on]
        kit = make.kit_for(BIND, world, seed=seed, goal=goal, jumps="jumps" in special)
        b, _, measures = make.make(kit, seed, teams, 10, goal=goal, special=special)
    plan = {k: v for k, v in b.plan.items() if k != "idea"}
    plan["name"] = f"{kit.world.name.title()} {seed % 1000}"
    plan.setdefault("world", kit.world.name)
    return keep(b.canvas, kit, plan, b.notes, [], measures["play"])
