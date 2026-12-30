#!/usr/bin/env python3
"""
tb_randommap.py - a random map, made by tools/levelgen from a few choices and a seed: no AI, nothing sent anywhere.

The same choices and seed give the same map on every PC, so it has a code to pass on (tb_mapcode.py). That holds only when every PC
learns the worlds from the same files: always those that the game writes of its own (tb_ours.py), never the disc's.

A program of its own, for the open editor to run and to stop (tb_randomdesk.py):
    TB_EDITOR_DATA=<the game's own files> python3 tb_randommap.py WORLD GOAL TEAMS SIZE CRAZY SPECIAL,SPECIAL SEED OUT_FOLDER
"PROGRESS n m" lines say how far it got; OUT_FOLDER is then a folder of the shelf's (tb_shelf.py), with the map's "code" in info.json.
"""
import json
import os
import sys
import zipfile
import zlib

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_mapcode  # noqa: E402
from tb_mapcode import Choices  # noqa: E402
from tb_paths import DATA  # noqa: E402

TRIES = 8            # designs to choose the best from
STEPS = TRIES + 3    # the world to learn first, which takes as long as some of them
NAMES = {"deathmatch": "Death Match", "domination": "Domination", "capture": "Capture", "bombball": "Bomb Ball"}


def limits():
    """what goes with what: the worlds of each battle, the most teams of a battle on a size, and what each degree takes when it is asked"""
    from levelgen import degrees, design, kit, objectives
    worlds = {g: [w.name for w in kit.WORLDS if objectives.level_for(w, g)] for g in tb_mapcode.GOALS}
    return {"worlds": worlds,
            "teams": {g: {n: design.most_teams(g, n) for n in tb_mapcode.SIZES} for g in tb_mapcode.GOALS},
            "degrees": [{"size": d.side, "teams": d.teams, "buddies": d.buddies} for d in degrees.DEGREES]}


def choose(seed, crazy=0, world="", goal="", size=0, teams=0, special=()):
    """the choices with what was left open filled in: the world and the battle by the seed, the size and the teams by the degree. What is
    left open always gives way to what was asked: a battle that holds the teams, a map with room for them (random.js says the same)"""
    can = limits()
    degree = can["degrees"][crazy]
    if goal and world and world not in can["worlds"][goal]:
        raise tb_mapcode.Wrong(f"There is no {NAMES[goal]} in the {world.title()}.")
    goals = [g for g in tb_mapcode.GOALS if goal in ("", g) and (not world or world in can["worlds"][g]) and teams <= can["teams"][g][size or max(tb_mapcode.SIZES)]]
    if not goals:
        most = max(can["teams"][g][size or max(tb_mapcode.SIZES)] for g in tb_mapcode.GOALS if goal in ("", g))
        where = f" on a map of {size} × {size}" if size and most < can["teams"][goal or "deathmatch"][max(tb_mapcode.SIZES)] else ""
        raise tb_mapcode.Wrong(f"{NAMES.get(goal, 'A battle')}{where} is for up to {most} teams.")
    goal = goals[seed % len(goals)]
    worlds = can["worlds"][goal]
    world = world or worlds[seed // 7 % len(worlds)]
    size = size or next(n for n in tb_mapcode.SIZES if n >= degree["size"] and teams <= can["teams"][goal][n])
    teams = teams or min(degree["teams"], can["teams"][goal][size])
    return Choices(world, goal, teams, size, crazy, frozenset(special) & set(tb_mapcode.SPECIAL), seed)


def check_of(path):
    """a number that tells one map from another: of its ground, things and rules, not of its name"""
    n = 0
    with zipfile.ZipFile(path) as z:
        man = json.loads(z.read("manifest.json"))
        for k in ("id", "name", "description"):
            man.pop(k)
        n = zlib.crc32(json.dumps(man, sort_keys=True).encode())
        for name in sorted(z.namelist()):
            if name != "manifest.json":
                n = zlib.crc32(z.read(name), zlib.crc32(name.encode(), n))
    return n & 255


def about(plan):
    """what a battle on the map has of its own, a sentence each"""
    out = [f"{NAMES[plan['goal']]} for {plan['teams']} teams."]
    if plan.get("buddies"):
        out.append(f"Up to {plan['buddies']} Buddies in a team.")
    pace = plan.get("pace", 1)
    if pace != 1:
        out.append("Very few crates fall." if pace > 1 else "Crates fall faster than usual.")
    if plan.get("black"):
        out.append(f"A black crate with something special falls in the middle every {plan['black']} seconds.")
    if plan.get("worth"):
        out.append(f"The flag in the middle is worth {plan['worth']}.")
    if plan.get("toys"):
        out.append("Crates build other things than usual in this world.")
    return out


def make_map(c, out, tell=lambda done, of: None):
    """the map of the choices c, as a folder of the shelf's"""
    import tb_shelf
    from levelgen import make
    tell(0, STEPS)
    kit = make.kit_for(os.path.join(DATA, "dat_estratto", "bind"), c.world, goal=c.goal, jumps="jumps" in c.special)
    b, _, measures = make.make(kit, c.seed, c.teams, TRIES, goal=c.goal, special=c.special, crazy=c.crazy, side=c.size,
                               tell=lambda i: tell(STEPS - TRIES + min(i, TRIES - 1), STEPS))
    plan = {k: v for k, v in b.plan.items() if k != "idea"}
    plan["name"], plan["about"] = f"{c.world.title()} {c.seed % 1000}", " ".join(about(plan))
    tb_shelf.write(out, b.canvas, kit, plan, b.notes, [], measures["play"])
    path = os.path.join(out, "map.tbmap")
    code = tb_mapcode.encode(c, check_of(path))
    said = dict(tb_shelf.stored(os.path.join(out, "info.json")), code=code, rules=about(plan))
    tb_shelf.stored(os.path.join(out, "info.json"), said)
    tb_shelf.describe(path, f"{plan['about']} Random map {code}, made without AI.".strip())
    return code


def main(world, goal, teams, size, crazy, special, seed, out):
    import prepare
    prepare.unpack_ours()
    c = Choices(world, goal, int(teams), int(size), int(crazy), frozenset(filter(None, special.split(","))), int(seed))
    print(make_map(c, out, lambda done, of: print("PROGRESS", done, of, flush=True)))


if __name__ == "__main__":
    main(*sys.argv[1:])
