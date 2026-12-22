"""Team Buddies - the teams of a level: how many there are, where player 1 starts, who is allied with whom.

A team is a pad of the level (PLD block 0), in order: nothing else says how many there are. What the game keeps
elsewhere is worked out from the pads here: the battles' most players ("battles" in a .tbmap), the owner of the goals in
a battle's script when the pads change places, and for alliances the lists of enemies and allies (type 8 records) and
the endings of a Death Match. docs/FORMATS.md, "Teams".
"""
import os
import struct
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import tb_mission  # noqa: E402
from tb_paths import DATA  # noqa: E402

RAW = os.path.join(DATA, "dat_estratto/raw")
MAX_TEAMS = 4    # what a battle on one PC has; online with 5 and 6 players the PC port adds the bases itself
STARTS = ("fixed", "shuffled")


# ------------------------------------------------------------- how many --
def slots(mission):
    """the teams the game has first units for on a map (DAT 956, as on the disc: a .tbmap does not carry it)"""
    with open(os.path.join(RAW, "0956.bin"), "rb") as f:
        f.seek(8 + mission * 8)
        return struct.unpack("<I", f.read(4))[0]


def disc_battles(mission):
    """[(type's name, most players)] of BATTLE SELECT's records of a map (DAT 3, as on the disc)"""
    with open(os.path.join(RAW, "0003.bin"), "rb") as f:
        d = f.read()
    n, first = struct.unpack_from("<2H", d, 4 + mission * 4)
    recs = [d[(first + k) * 4:(first + k) * 4 + 2] for k in range(n)]
    return [(tb_mission.BATTLES[r[1]], r[0]) for r in recs if r[1] in tb_mission.BATTLES]


def battles(manifest, mission):
    """the battles a custom map is played in, as its manifest or else its base map has them"""
    if manifest.get("battles"):
        return [dict(b) for b in manifest["battles"]]
    return [{"type": t, "players": n} for t, n in disc_battles(mission)
            if not manifest.get("modes") or t in manifest["modes"]]


def set_count(manifest, mission, count):
    """The manifest's battles for as many teams as the map has. 5 and 6 players are the maker's own choice (online,
    where the port adds the bases) and stay. The base map's battles are written out only when they say otherwise."""
    count = max(2, min(MAX_TEAMS, count))
    now = battles(manifest, mission)
    new = [dict(b, players=b.get("players", 4) if b.get("players", 4) > MAX_TEAMS else count) for b in now]
    if new and new != now:
        manifest["battles"] = new
    return manifest


# --------------------------------------------------------------- sides --
def relations(sides):
    """sides (a number per team) -> {team: {nemici, alleati}}"""
    every = range(len(sides))
    return {t: {"nemici": [u for u in every if sides[u] != sides[t]],
                "alleati": [u for u in every if u != t and sides[u] == sides[t]]} for t in every}


def get_sides(ms, count):
    """The script's alliances of the first count teams: a side's number per team, None when everyone is on their own,
    "custom" when they are not sides (one-way, or a team that is neither enemy nor ally)."""
    rel = tb_mission.get_relations(ms, count)
    sides = []
    for t in range(count):
        with_ = [u for u in range(t) if u in rel[t]["alleati"]]
        sides.append(sides[with_[0]] if with_ else max(sides, default=-1) + 1)
    if any(sorted(want[k]) != sorted(rel[t][k]) for t, want in relations(sides).items() for k in want):
        return "custom"
    return sides if len(set(sides)) < count else None


def _own_teams(sensor):
    """the teams of a sensor that only counts who has anybody left, None for another kind"""
    if sensor["mode"] != 0 or sensor["units"] or sensor["zones"] or not sensor["teams"]:
        return None
    return {t for t, animals in sensor["teams"] if not animals}


def last_standing(m):
    """The endings (their places among the records) that say who is the last one left: the disc's "one team left, it
    wins", or the ones set_sides() makes, "these teams win when none of the others is left"."""
    conds = [r for r in m["records"] if r["t"] == 4]
    sensors = [r for r in m["records"] if r["t"] == 3]
    out = []
    for i, r in enumerate(m["records"]):
        if r["t"] != 5 or len(r["conds"]) != 1:
            continue
        c = conds[r["conds"][0]]
        teams = _own_teams(sensors[c["a"]]) if c["op"] == 0 and 0 <= c["a"] < len(sensors) else None
        if teams is None:
            continue
        if (r["teams"] is None and c["value"] == 1) or (r["teams"] and c["value"] == 0 and not teams & set(r["teams"])):
            out.append(i)
    return out


def _drop(m, t, nth):
    """takes the nth record of type t (3 or 4) out when nothing names it, and renumbers those after it"""
    recs = m["records"]
    named = []    # (list or dict, key) of every place that names a record of this type
    for r in recs:
        if t == 4:
            named += [(r["conds"], k) for k in range(len(r.get("conds") or []))]
        elif r["t"] == 4:
            named += [(r, "a"), (r, "b")]
        elif r["t"] == 1:
            named += [(s, 0) for s in r["strengths"]]
    named += [(m["start"], k) for k in range(len(m["start"]))] if t == 4 else [(m, "hudSensor")]
    if any(box[k] == nth for box, k in named):
        return
    recs.remove([r for r in recs if r["t"] == t][nth])
    for box, k in named:
        if box[k] > nth:
            box[k] -= 1
    if t == 3:
        for k, r in enumerate(r for r in recs if r["t"] == 3):
            r["id"] = k


def _remove_ending(m, i):
    ending = m["records"].pop(i)
    for c in sorted(ending["conds"], reverse=True):
        sensor = [r for r in m["records"] if r["t"] == 4][c]["a"]
        _drop(m, 4, c)
        if sensor >= 0:
            _drop(m, 3, sensor)
    return ending


def _add_ending(m, like, teams, counted, value):
    """teams (None: whoever it is) win when exactly value of the counted teams have anybody left"""
    n = {t: sum(r["t"] == t for r in m["records"]) for t in (3, 4)}
    m["records"] += [
        {"t": 3, "id": n[3], "mode": 0, "scope": 0, "enabled": -1, "strength": 0, "owner": -1, "units": [],
         "teams": [[t, 0] for t in counted], "props": [], "items": [], "zones": []},
        {"t": 4, "a": n[3], "op": 0, "value": value, "b": -1},
        dict(like, conds=[n[4]], teams=teams)]


def set_sides(ms, sides, count):
    """The script with its first count teams in these sides (None: everyone on their own). A Death Match also gets an
    ending for each side: allies can't hurt each other, so the disc's "one team left" would never come."""
    if sides is not None:
        sides = [int(s) for s in sides[:count]]
        if len(sides) != count or count > MAX_TEAMS:
            raise ValueError("alliances: a side for each of the map's teams")
        if len(set(sides)) == 1:
            raise ValueError("alliances: with every team on one side nobody is left to beat")
        if len(set(sides)) == count:
            sides = None
    if sides is None and get_sides(ms, count) is None and not any(
            tb_mission.to_model(ms)["records"][i]["teams"] for i in last_standing(tb_mission.to_model(ms))):
        return ms
    m = tb_mission.to_model(ms)
    ends = last_standing(m)
    if ends:
        like = m["records"][ends[0]]
        for i in reversed(ends):
            _remove_ending(m, i)
        if sides is None:
            _add_ending(m, like, None, range(MAX_TEAMS), 1)
        else:
            for s in sorted(set(sides)):
                _add_ending(m, like, [t for t in range(count) if sides[t] == s],
                            [t for t in range(count) if sides[t] != s], 0)
    ms = tb_mission.from_model(m, ms)
    tb_mission.set_relations(ms, relations(sides if sides is not None else list(range(count))))
    return tb_mission.from_model(tb_mission.to_model(ms), ms)   # its counters, with the records added


# --------------------------------------------------------------- order --
def new_numbers(order):
    """order: for each team now, the number it had (-1: a new one) -> what each number 0 to 3 becomes. The numbers of
    teams that are gone take the ones left over, so a script's goals never end up with two owners in one."""
    to = {old: new for new, old in enumerate(order) if 0 <= old < MAX_TEAMS and new < MAX_TEAMS}
    free = [n for n in range(MAX_TEAMS) if n not in to.values()]
    for old in range(MAX_TEAMS):
        if old not in to:
            to[old] = free.pop(0)
    return to


def renumber_goals(ms, order):
    """Capture's pens and Bomb Ball's goals stand by their team's base and name it by its number: when the teams
    change places on the list, the goal goes with the base."""
    to = new_numbers(order)
    if all(a == b for a, b in to.items()):
        return ms
    m = tb_mission.to_model(ms)
    for r in m["records"]:
        if r["t"] == 3 and r["mode"] == 6:
            r["owner"] = to.get(r["owner"], r["owner"])
            r["teams"] = r["teams"] and [[to.get(t, t), animals] for t, animals in r["teams"]]
    return tb_mission.from_model(m, ms)
