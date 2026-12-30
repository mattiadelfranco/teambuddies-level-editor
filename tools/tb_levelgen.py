#!/usr/bin/env python3
"""tb_levelgen.py - makes new levels in the style of the game's own (docs/LEVELGEN.md).

It learns the style from your disc's levels each time (seconds), designs several levels, keeps the best and writes a
.tbmap: open it in the level editor or put it in the game's maps folder. No network, no account, nothing to pay.

  python3 tools/tb_levelgen.py --world snow --out snow.tbmap --preview snow.png
  python3 tools/tb_levelgen.py --world desert --goal domination --teams 4 --seed 7 --out dunes.tbmap
  python3 tools/tb_levelgen.py --world farm --save-plan plan.json --out farm.tbmap     (the plan it made, to edit)
  python3 tools/tb_levelgen.py --plan plan.json --out mine.tbmap                       (a plan of yours, or an AI's)
"""
import argparse
import json
import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from levelgen import extras, make, plans, save  # noqa: E402
from levelgen.build import Failed  # noqa: E402
from levelgen.design import IDEAS, most_teams  # noqa: E402
from levelgen.kit import WORLDS  # noqa: E402
from levelgen.objectives import GOALS  # noqa: E402
from tb_paths import DATA  # noqa: E402


def slug(s):
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-") or "level"


def main(argv=None):
    p = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--world", default="", choices=[""] + [w.name for w in WORLDS], help="default: any")
    p.add_argument("--goal", default="deathmatch", choices=GOALS)
    p.add_argument("--teams", type=int, default=4, choices=range(2, 13, 2), metavar="2-12")
    p.add_argument("--size", type=int, default=64, choices=(64, 96, 120), help="tiles a side")
    p.add_argument("--crazy", type=int, default=0, choices=range(5), help="0: like the game's own maps, 4: everything at once")
    p.add_argument("--seed", type=int, default=0, help="another number, another level")
    p.add_argument("--idea", default="", choices=[""] + list(IDEAS), help="the kind of layout; default: any")
    p.add_argument("--special", default="all", help=f"special things to put on it: all (but {','.join(extras.ASKED)}), none, or some of {','.join(extras.KINDS)}")
    p.add_argument("--tries", type=int, default=16, help="how many designs to choose from")
    p.add_argument("--plan", help="build this plan (JSON) instead of designing one")
    p.add_argument("--save-plan", help="write the plan of the level here")
    p.add_argument("--preview", help="write a picture of the level from above here (needs Pillow)")
    p.add_argument("--name", default="")
    p.add_argument("--author", default="unknown")
    p.add_argument("--out", required=True, help="the .tbmap to write")
    a = p.parse_args(argv)
    special = {"all": set(extras.KINDS) - extras.ASKED, "none": set()}.get(a.special) or {k for k in a.special.split(",") if a.special != "none"}
    if special - set(extras.KINDS):
        p.error(f"--special: some of {', '.join(extras.KINDS)}, all or none")
    if not a.plan and a.teams > most_teams(a.goal, a.size):
        p.error(f"--teams: at most {most_teams(a.goal, a.size)} in {a.goal} on {a.size} tiles")
    data = os.path.join(DATA, "dat_estratto", "bind")
    if not os.path.isdir(data):
        p.error(f"the disc's levels are not in {data}: run tools/setup.py first")
    try:
        if a.plan:
            with open(a.plan, encoding="utf-8") as f:
                plan = plans.check(json.load(f))
            goal = plan["goal"]
            kit = make.kit_for(data, plan["world"], plan.get("textures", 0), goal=goal)
            b, score, _, bad = make.from_plan(kit, plan, a.tries)
            for s in bad:
                print("⚠", s)
        else:
            goal = a.goal
            kit = make.kit_for(data, a.world, seed=a.seed, goal=goal, jumps="jumps" in special)
            b, score, _ = make.make(kit, a.seed, a.teams, a.tries, a.idea, goal=goal, special=special, crazy=a.crazy, side=a.size)
    except (Failed, ValueError) as x:
        print(f"no level: {x}", file=sys.stderr)
        return 1
    for s in b.notes:
        print("note:", s)
    name = a.name or b.plan.get("name") or f"{kit.world.name.title()} {b.plan['seed']}"
    save.package(b.canvas, kit, a.out, name, a.author, f"{slug(a.author)}.{slug(name)}", goal=goal, plan=b.plan)
    if a.save_plan:
        with open(a.save_plan, "w", encoding="utf-8") as f:
            json.dump(dict(b.plan, name=name), f, indent=1)
    if a.preview:
        save.preview(b.canvas, kit).save(a.preview)
    print(f"{a.out}: {name}, {kit.world.name}, {goal}, {len(b.canvas.pads)} teams, score {score:.2f} (lower is closer to the game's)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
