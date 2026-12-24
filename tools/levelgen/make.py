"""From a wish to a level: design, build, check, keep the best."""
import numpy as np

from . import build, check, design, extras, objectives, size
from .kit import WORLDS, Kit


def kit_for(data, world="", entry=0, seed=0, goal="deathmatch", jumps=False):
    """a world's textures and models: those of entry, or the ones the goal needs; jumps: with launch pads, where there are"""
    rng = np.random.default_rng(seed)
    w = next((w for w in WORLDS if w.name == world), None)
    if world and not w:
        raise ValueError(f"unknown world {world!r}: one of {', '.join(w.name for w in WORLDS)}")
    if not entry:
        able = [x for x in WORLDS if objectives.level_for(x, goal)]
        w = w or able[rng.integers(len(able))]
        if w not in able:
            raise ValueError(f"the game has no {goal} level in the {w.name}: one of {', '.join(x.name for x in able)}")
        entry = objectives.level_for(w, goal)
        if jumps and goal in ("deathmatch", "domination"):       # the other goals need their own map's
            entry = extras.PADS_IN.get(w.name, entry)
    return Kit(data, entry)


def goals(kit):
    return check.goals(kit, lambda e: kit.read(kit.data, e)[:2])


def make(kit, seed=0, teams=4, tries=24, what="", name="", goal="deathmatch", special=()):
    """the best of several designs: (builder, score, measures). special: which of extras.KINDS to put on the map"""
    size.set(64)            # the designs of design.py are the size of the game's maps
    want, best, why = goals(kit), None, []
    special = set(special) & extras.able(kit, goal)
    for i in range(tries * 5):
        if i >= tries and best:                          # more tries only while none has passed
            break
        plan = design.plan(kit, seed * 1000 + i, teams, name, what, goal)
        plan.update(extras.random_ones(np.random.default_rng(plan["seed"]), kit, plan, special))
        try:
            b = build.build(kit, plan)
        except build.Failed as x:
            why.append(str(x))
            continue
        s, bad, now, mine = check.score(b.canvas, kit, want)
        if bad:
            why += bad
            continue
        s += .25 * len(b.notes) + len(special - extras.got(b.canvas))
        if best is None or s < best[1]:
            best = b, s, {"play": now, "style": mine}
    if best is None:
        raise build.Failed("no design passed the checks: " + "; ".join(sorted(set(why))))
    return best


def from_plan(kit, plan, tries=12):
    """a plan written by someone, built with several seeds: (builder, score, measures, problems)"""
    want, best, why = goals(kit), None, []
    for i in range(tries):
        try:
            b = build.build(kit, dict(plan, seed=plan.get("seed", 0) + i))
        except build.Failed as x:
            why.append(str(x))
            continue
        s, bad, now, mine = check.score(b.canvas, kit, want)
        s += .25 * len(b.notes)
        if best is None or s < best[1]:
            best = b, s, {"play": now, "style": mine}, bad
    if best is None:
        raise build.Failed("; ".join(sorted(set(why))))
    return best
