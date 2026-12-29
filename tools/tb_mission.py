"""Team Buddies - mission script (DAT entry 558 + slot, resource id 0x22f + slot): a battle's rules.

Every tick the engine measures with SENSORS (type 3), tests them with CONDITIONS (4), runs the RULES (1) whose
conditions all hold and ends the battle with the ENDINGS (5, 6, 13, 14, 15); the other records set the level up. What
each record and field means, and the engine's code that reads it: docs/FORMATS.md, "Mission script".

parse()/serialize() cut the file into records and back; to_model()/from_model() turn them into what the editor's page
shows and changes; get_relations()/set_relations() are the alliances matrix (type 8).
"""
import os
import struct
import sys

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from tb_paths import DATA, DISC, FILES, PORT_MAPS, MODS, CACHE, has_disc  # noqa: E402
SYS_BIN = os.path.join(DATA, "estratto/SYS.BIN")
ENTRY_BASE = 558          # slot s -> DAT entry 558+s (settore della
                          # tabella risorse SYS 0x800450e4, id 0x22f+m; la
                          # colonna size della tabella DAT è sfasata di 1:
                          # la size vera viene dalla tabella SYS)
_RESTAB = None



# --- mappa missione -> slot script (albero del menu, 0002.bin @0x800) ---
# Lo script della missione m NON e' l'entry 558+m: il menu scrive in d8d8 lo
# SLOT del leaf selezionato (per modo di gioco) e il motore carica la risorsa
# 0x22f+slot = DAT entry 558+slot. Le missioni con piu' leaf hanno varianti
# per modo (campagna=modo0; le arene MP usano modi 2-5 = formato partita).
MISSION_SLOTS = {
    0: [(0, 0), (1, 1)], 1: [(0, 2)], 2: [(0, 3)], 3: [(0, 4)], 4: [(0, 5)],
    5: [(0, 6)], 6: [(0, 7), (1, 8)], 7: [(0, 9)], 8: [(0, 10), (1, 11)],
    9: [(0, 12)], 10: [(0, 13)], 11: [(0, 14), (1, 15)], 12: [(0, 16)],
    13: [(0, 17)], 14: [(0, 18)], 15: [(0, 19)], 16: [(0, 20)],
    17: [(0, 21), (1, 22)], 18: [(0, 23)], 19: [(0, 24)], 20: [(0, 25)],
    21: [(0, 26), (1, 27)], 22: [(0, 28)], 23: [(0, 29)], 24: [(0, 30)],
    25: [(0, 31), (1, 32)], 26: [(0, 33)], 27: [(0, 34)], 28: [(0, 35)],
    29: [(0, 36)], 30: [(0, 37)], 31: [(0, 38), (1, 39)], 32: [(5, 40)],
    33: [(0, 41)], 34: [(4, 42)], 35: [(3, 43)], 36: [(3, 44)], 37: [(3, 45)],
    38: [(2, 46)], 39: [(2, 47)], 40: [(2, 48)], 41: [(2, 49)], 42: [(4, 50)],
    43: [(4, 51)], 44: [(4, 52)], 45: [(3, 53)],
}

def _res(slot):
    """(settore, size) dello script di uno slot dalla tabella SYS."""
    global _RESTAB
    if _RESTAB is None:
        d = open(SYS_BIN, "rb").read()
        tab = 0x800450e4 - 0x80038f80
        _RESTAB = [struct.unpack_from("<II", d, tab + (0x22f + m) * 8)
                   for m in range(54)]
    return _RESTAB[slot]

def _u32(d, o):
    return struct.unpack_from("<I", d, o)[0]


def _i32(d, o):
    return struct.unpack_from("<i", d, o)[0]


def record_size(d, o):
    """Lunghezza del record che inizia a offset o (dai decompile ENG)."""
    t = _u32(d, o)
    if t == 1:
        b = o + 4                      # blob header 0x18
        cc, cd, d2, d1 = d[b + 4], d[b + 6], d[b + 7], d[b + 8]
        ce, cf, d4, d6 = d[b + 9], d[b + 10], d[b + 11], d[b + 12]
        d8, da, n15 = d[b + 13], d[b + 14], d[b + 15]
        d0 = _u32(d, b + 0x14)
        words = (cc + d2 + cd * 2 + ce) * 2 + d1 + cf * 2 + d4 * 4 \
            + d6 + d8 + da * 2 + n15 + d0 * 4
        return 0x1c + words * 4
    if t == 2:
        return 0x10
    if t == 3:
        n = 0x30 + _i32(d, o + 0x10) * 8 + _i32(d, o + 0x18) * 16 \
            + _i32(d, o + 0x24) * 8 + _i32(d, o + 0x2c) * 4
        if _i32(d, o + 0x14) != -1:
            n += _i32(d, o + 0x14) * 8
        return n
    if t == 4:
        return 0x14
    if t in (5, 6, 13, 14, 15):
        b4 = struct.unpack_from("<b", d, o + 4)[0]
        b5 = struct.unpack_from("<b", d, o + 5)[0]
        b6 = struct.unpack_from("<b", d, o + 6)[0]
        n = 0x10 + b4 * 4 + b6 * 4 + _i32(d, o + 0xc) * 4
        if b5 != -1:
            n += b5 * 4
        return n
    if t == 7:
        return 8 + _u32(d, o + 4) * 16
    if t == 8:
        return 0x1c + _u32(d, o + 4) * 4 + _u32(d, o + 8) * 4
    if t == 9:
        return 0x10
    if t == 10:
        return 0x24
    if t == 11:
        return 0x14
    if t == 12:
        return 0xc + struct.unpack_from("<h", d, o + 6)[0] * 8 \
            + _i32(d, o + 8) * 4
    raise ValueError(f"tipo record sconosciuto {t} a offset {o:#x}")


def parse(d):
    """-> {header: bytes, indices: [u32], records: [{type, off, data}], tail}"""
    n_rec = struct.unpack_from("<h", d, 0x28)[0]
    n_idx = struct.unpack_from("<h", d, 0x2a)[0]
    p = 0x38
    indices = list(struct.unpack_from(f"<{n_idx}I", d, p)) if n_idx else []
    p += n_idx * 4
    records = []
    for _ in range(max(n_rec, 0)):
        size = record_size(d, p)
        records.append({"type": _u32(d, p), "off": p, "data": bytes(d[p:p + size])})
        p += size
    return {"header": bytes(d[:0x38]), "indices": indices,
            "records": records, "tail": bytes(d[p:])}


def serialize(ms):
    """Ricostruisce il file (byte-identico se non modificato)."""
    hdr = bytearray(ms["header"])
    struct.pack_into("<h", hdr, 0x28, len(ms["records"]))
    struct.pack_into("<h", hdr, 0x2a, len(ms["indices"]))
    out = bytes(hdr) + struct.pack(f"<{len(ms['indices'])}I", *ms["indices"])
    for r in ms["records"]:
        out += r["data"]
    return out + ms["tail"]


# ---------------------------------------------------------------- alleanze --
def get_relations(ms, n_teams):
    """Simula i record tipo 8 in ordine -> per squadra {nemici, alleati}.
    Le liste runtime partono vuote al level load; a fine load il motore
    (ENG FUN_800712a4) rende nemica di TUTTE le altre ogni squadra rimasta
    con entrambe le liste vuote (default tutti-contro-tutti)."""
    rel = {t: {"nemici": [], "alleati": []} for t in range(n_teams)}
    touched = set()
    for r in ms["records"]:
        if r["type"] != 8:
            continue
        d = r["data"]
        na, nb = _u32(d, 4), _u32(d, 8)
        team, flags = _u32(d, 0xc), _u32(d, 0x10)
        if team >= n_teams:
            continue
        if flags & 1:
            rel[team]["nemici"] = []
        if na or nb:
            touched.add(team)
        lst = struct.unpack_from(f"<{na + nb}I", d, 0x1c)
        for v in lst[:na]:
            if v < n_teams and v != team and v not in rel[team]["nemici"]:
                rel[team]["nemici"].append(v)
        for v in lst[na:]:
            if v < n_teams and v != team and v not in rel[team]["alleati"]:
                rel[team]["alleati"].append(v)
    for t in range(n_teams):                       # default del motore
        if t not in touched and not rel[t]["nemici"] and not rel[t]["alleati"]:
            rel[t]["nemici"] = [u for u in range(n_teams) if u != t]
    return rel


def set_relations(ms, rel):
    """Riscrive le liste dei record tipo 8: per ogni squadra in rel
    {team: {nemici: [...], alleati: [...]}} modifica l'ULTIMO record tipo 8
    della squadra (flags/extra intatti), svuota le liste degli eventuali
    record precedenti della stessa squadra, e APPENDE un record nuovo
    (flags=1 = azzera prima) per le squadre senza record."""
    by_team = {}
    for i, r in enumerate(ms["records"]):
        if r["type"] == 8:
            by_team.setdefault(_u32(r["data"], 0xc), []).append(i)
    for team, cfg in rel.items():
        team = int(team)
        nem = [int(v) for v in cfg.get("nemici", [])]
        all_ = [int(v) for v in cfg.get("alleati", [])]
        if not nem and not all_:
            all_ = [team]          # vedi sotto: evita il default del motore
        idxs = by_team.get(team, [])
        if idxs:
            for i in idxs[:-1]:                    # svuota i precedenti
                d = bytearray(ms["records"][i]["data"][:0x1c])
                struct.pack_into("<II", d, 4, 0, 0)
                ms["records"][i]["data"] = bytes(d)
            i = idxs[-1]
            head = bytearray(ms["records"][i]["data"][:0x1c])
            struct.pack_into("<II", head, 4, len(nem), len(all_))
            ms["records"][i]["data"] = bytes(head) + struct.pack(
                f"<{len(nem) + len(all_)}I", *nem, *all_)
        else:
            if not nem and not all_:
                all_ = [team]      # liste vuote = default "nemico di tutti";
                                   # auto-alleanza innocua per dire "neutrale"
            head = struct.pack("<7I", 8, len(nem), len(all_), team, 1, 0, 0)
            ms["records"].append({"type": 8, "off": -1, "data": head + struct.pack(
                f"<{len(nem) + len(all_)}I", *nem, *all_)})
    return ms


# --------------------------------------------------------------- the model --
# A record as a dict the editor's page reads and changes (docs/FORMATS.md, "Mission script"): lists in place of counts,
# so nothing here can get out of step with a record's length. to_model() -> from_model() gives the same bytes back.
# A condition, rule or sensor is named elsewhere by its place among the records of ITS OWN type.
ENDINGS = (5, 6, 13, 14, 15)
# how many of each the engine has room for (its structs' fixed arrays: more would write over what follows)
RULE_LIMITS = {"zones": 2, "unitsRandom": 2, "unitsAt": 2, "conds": 6, "objs": 2, "props": 2, "crates": 2,
               "anims": 4, "rearm": 4, "strengths": 4, "spawnProps": 2}
SENSOR_LIMITS = {"units": 4, "teams": 4, "props": 2, "items": 2, "zones": 4}
ENDING_LIMITS = {"conds": 10, "teams": 4, "unlocks": 4, "missions": 7}
ENDING_TEAMS_ALONE = 8   # an ending's teams (+52) go on into its unlocks (+60) when it has none
START_LIMIT = 4       # the loader keeps the start actions in four words of its stack (ENG 8006fda8)
# a rule's lists in the file's order: (key, ints per item, its counter's place in the record; None: the u32 at 0x18)
RULE_LISTS = (("zones", 2, 8), ("unitsRandom", 2, 11), ("unitsAt", 4, 10), ("conds", 1, 12), ("objs", 2, 13),
              ("props", 2, 14), ("crates", 4, 15), ("anims", 1, 16), ("rearm", 1, 17), ("strengths", 2, 18),
              ("spawnProps", 4, None))
# the header's twelve counters (+0x10): the records of these types, for the engine's allocations
COUNTED = ((1,), (2,), (3,), (4,), (5, 13, 14, 15), (6,), (7,), (8,), (9,), (10,), (11,), (12,))
# records that are only numbers, one after the other
PLAIN = {
    2: ("unit", "health", "spare"),
    4: ("a", "op", "value", "b"),
    9: ("angle", "x", "z"),
    10: ("x", "z", "w", "h", "a0", "a1", "b0", "b1"),
    11: ("team", "health", "x", "z"),
}


def _take(d, o, n, width):
    """n items of width ints at o: plain ints for width 1, lists else"""
    v = struct.unpack_from(f"<{n * width}i", d, o)
    return list(v) if width == 1 else [list(v[k * width:(k + 1) * width]) for k in range(n)]


def _put(items, width):
    flat = [int(v) for it in items for v in ([it] if width == 1 else it)]
    if len(flat) != len(items) * width:
        raise ValueError("mission script: a list's item has the wrong number of values")
    return struct.pack(f"<{len(flat)}i", *flat)


def record_to_model(r):
    d, t = r["data"], r["type"]
    m = {"t": t}
    if t in PLAIN:
        m.update(zip(PLAIN[t], struct.unpack_from(f"<{len(PLAIN[t])}i", d, 4)))
    elif t == 1:
        m["mode"] = _i32(d, 4)
        m["ownerPoints"], m["otherPoints"] = struct.unpack_from("<2h", d, 0x14)
        m["unread"] = [d[9], d[19]]
        o = 0x1c
        if d[19]:
            raise ValueError("mission script: a rule with data the format does not know")
        for key, width, at in RULE_LISTS:
            n = _u32(d, 0x18) if at is None else d[at]
            m[key] = _take(d, o, n, width)
            o += n * width * 4
    elif t == 3:
        m.update(id=_i32(d, 4), mode=_i32(d, 8), scope=_i32(d, 0xc), enabled=_i32(d, 0x1c), strength=_i32(d, 0x20),
                 owner=_i32(d, 0x28))
        o = 0x30
        for key, width, at in (("units", 2, 0x10), ("teams", 2, 0x14), ("props", 2, 0x24), ("items", 1, 0x2c),
                               ("zones", 4, 0x18)):
            n = _i32(d, at)
            m[key] = _take(d, o, max(n, 0), width) if n != -1 else None   # teams -1: any team
            o += max(n, 0) * width * 4
    elif t in ENDINGS:
        nc, nt, nu, lose, screen, b9, win, b11 = struct.unpack_from("<bbbBBBBB", d, 4)
        m.update(loseMsg=lose, winMsg=win, screen=screen, unread=[b9, b11])
        o = 0x10
        for key, n in (("conds", nc), ("teams", nt), ("unlocks", nu), ("missions", _i32(d, 0xc))):
            m[key] = _take(d, o, max(n, 0), 1) if n != -1 else None       # teams -1: every team
            o += max(n, 0) * 4
    elif t == 7:
        m["craters"] = _take(d, 8, _u32(d, 4), 4)
    elif t == 8:
        ne, na = _u32(d, 4), _u32(d, 8)
        m.update(zip(("team", "flags", "extra", "stack"), struct.unpack_from("<4i", d, 0xc)))
        m["enemies"] = _take(d, 0x1c, ne, 1)
        m["allies"] = _take(d, 0x1c + ne * 4, na, 1)
    elif t == 12:
        m["raw"] = list(struct.unpack_from(f"<{(len(d) - 4) // 4}i", d, 4))
    return m


def model_to_record(m):
    t = m["t"]
    if t in PLAIN:
        d = struct.pack(f"<{len(PLAIN[t]) + 1}i", t, *(int(m[k]) for k in PLAIN[t]))
    elif t == 1:
        head = bytearray(0x1c)
        struct.pack_into("<2i", head, 0, 1, int(m["mode"]))
        struct.pack_into("<2h", head, 0x14, int(m["ownerPoints"]), int(m["otherPoints"]))
        head[9] = m.get("unread", [0, 0])[0]
        body = b""
        for key, width, at in RULE_LISTS:
            items = m.get(key) or []
            if at is None:
                struct.pack_into("<I", head, 0x18, len(items))
            else:
                head[at] = len(items)
            body += _put(items, width)
        d = bytes(head) + body
    elif t == 3:
        n = {k: -1 if m[k] is None else len(m[k]) for k in ("units", "teams", "props", "items", "zones")}
        d = struct.pack("<12i", 3, int(m["id"]), int(m["mode"]), int(m["scope"]), n["units"], n["teams"], n["zones"],
                        int(m["enabled"]), int(m["strength"]), n["props"], int(m["owner"]), n["items"])
        for key, width in (("units", 2), ("teams", 2), ("props", 2), ("items", 1), ("zones", 4)):
            d += _put(m[key] or [], width)
    elif t in ENDINGS:
        b9, b11 = m.get("unread", [255, 0])
        d = struct.pack("<ibbbBBBBBi", t, len(m["conds"]), -1 if m["teams"] is None else len(m["teams"]),
                        len(m["unlocks"]), int(m["loseMsg"]), int(m["screen"]), b9, int(m["winMsg"]), b11,
                        len(m["missions"]))
        for key in ("conds", "teams", "unlocks", "missions"):
            d += _put(m[key] or [], 1)
    elif t == 7:
        d = struct.pack("<2i", 7, len(m["craters"])) + _put(m["craters"], 4)
    elif t == 8:
        d = struct.pack("<7i", 8, len(m["enemies"]), len(m["allies"]), int(m["team"]), int(m["flags"]),
                        int(m["extra"]), int(m["stack"])) + _put(m["enemies"], 1) + _put(m["allies"], 1)
    elif t == 12:
        d = struct.pack(f"<{len(m['raw']) + 1}i", 12, *(int(v) for v in m["raw"]))
    else:
        raise ValueError(f"mission script: unknown record type {t}")
    if record_size(d, 0) != len(d):
        raise ValueError(f"mission script: a record of type {t} has the wrong length")
    return {"type": t, "off": -1, "data": d}


def to_model(ms):
    h = ms["header"]
    return {"timeLimit": _i32(h, 0x2c), "hudSensor": struct.unpack_from("<h", h, 0x30)[0],
            "hudTotal": struct.unpack_from("<h", h, 0x32)[0], "powerUps": _i32(h, 0x34),
            "start": list(ms["indices"]), "records": [record_to_model(r) for r in ms["records"]]}


def check_model(m, was=None):
    """Refuses what the engine would read past or write over: a condition, sensor or rule that is not there, and lists
    longer than the engine's room for them (unless the disc's own script, was, had one as long)."""
    recs = m["records"]
    count = {t: sum(r["t"] == t for r in recs) for t in range(1, 16)}

    def at(i, t, what, none=False):
        if not (0 <= int(i) < count[t] or (none and int(i) == -1)):
            raise ValueError(f"mission script: {what} {i} does not exist")

    def longest(t, key):
        return max((len(r.get(key) or []) for r in (was or {"records": []})["records"] if r["t"] == t), default=0)

    # two of the disc's scripts test a sensor -1: kept as they are, not to be made anew
    odd = {(r["op"], r["a"]) for r in (was or {"records": []})["records"] if r["t"] == 4 and r["a"] == -1}
    limits = {1: RULE_LIMITS, 3: SENSOR_LIMITS, **{t: ENDING_LIMITS for t in ENDINGS}}
    for r in recs:
        t = r["t"]
        for key, most in limits.get(t, {}).items():
            if key == "teams" and t in ENDINGS and not r["unlocks"]:
                most = ENDING_TEAMS_ALONE
            if len(r.get(key) or []) > max(most, longest(t, key)):
                raise ValueError(f"mission script: at most {most} {key} fit in one record")
        for c in r.get("conds") or []:
            at(c, 4, "condition")
        if t == 1:
            for c in r["rearm"]:
                at(c, 1, "rule")
            for c in r["anims"]:
                at(c, 10, "ground animation")
            for c, _ in r["strengths"]:
                at(c, 3, "sensor")
        elif t == 4:
            at(r["a"], 3, "sensor", none=r["op"] in (19, 20) or (r["op"], r["a"]) in odd)
            at(r["b"], 3, "sensor", none=not 7 <= r["op"] <= 12)
    if len(m["start"]) > START_LIMIT:
        raise ValueError(f"mission script: at most {START_LIMIT} actions fit at the start")
    for c in m["start"]:
        at(c, 4, "start action")
    check_points(recs)
    at(m["hudSensor"], 3, "HUD sensor", none=True)
    ids = [r["id"] for r in recs if r["t"] == 3]
    if ids != list(range(len(ids))):
        raise ValueError("mission script: the sensors are not numbered in order")
    if len(recs) > 0x7fff:
        raise ValueError("mission script: too many records")


def check_points(recs):
    """A rule that gives points looks for the zone in its own conditions (op 13; Capture: op 0), else in another rule
    with an op 13 that shares its clock (GAME 800efa10); with none of them it reads through a null pointer."""
    conds, sensors, rules = ([r for r in recs if r["t"] == t] for t in (4, 3, 1))

    def of(r):
        return [conds[c] for c in r["conds"]]

    def clocks(r):
        return {c["a"] for c in of(r) if c["a"] >= 0 and sensors[c["a"]]["mode"] == 5}

    for n, r in enumerate(rules):
        if not (r["ownerPoints"] or r["otherPoints"]):
            continue
        if any(c["op"] == 13 or (c["op"] == 0 and c["a"] >= 0 and sensors[c["a"]]["zones"]) for c in of(r)):
            continue
        if not any(x is not r and clocks(x) & clocks(r) and any(c["op"] == 13 for c in of(x)) for x in rules):
            raise ValueError(f"mission script: rule {n + 1} gives points, but no rule with its clock watches a zone")


def from_model(m, ms):
    """the script with the model's contents; ms: the one it was made from (what the header has besides)"""
    check_model(m, to_model(ms))
    recs = [model_to_record(r) for r in m["records"]]
    h = bytearray(ms["header"])
    types = [r["type"] for r in recs]
    struct.pack_into("<12h", h, 0x10, *(sum(t in kinds for t in types) for kinds in COUNTED))
    struct.pack_into("<i2hi", h, 0x2c, int(m["timeLimit"]), int(m["hudSensor"]), int(m["hudTotal"]), int(m["powerUps"]))
    return {"header": bytes(h), "indices": [int(i) for i in m["start"]], "records": recs, "tail": ms["tail"]}


# ------------------------------------------------------------------ file IO --
# the battle types of MISSION_SLOTS' leaves (SYS DAT_8004d8da): 0 the story, 5 the tutorial, 1-4 what BATTLE SELECT
# offers, by the name a .tbmap's manifest and rules/ use
BATTLES = {1: "deathmatch", 2: "capture", 3: "domination", 4: "bombball"}


def battle_slot(mission, mode):
    """the slot whose script the PC port gives a battle of this type on this map: the map's own, else the first of the
    game's maps that has the type (the port's cdrom.cpp, maps_table); None when there is none"""
    for m in [mission] + sorted(MISSION_SLOTS):
        for kind, slot in MISSION_SLOTS.get(m, []):
            if kind == mode:
                return slot
    return None


def disc_bytes(slot):
    """a slot's script as the disc has it (settore+size dalla tabella SYS: i raw estratti hanno size sfasate), or as the game
    writes it where there is no disc"""
    if not has_disc():
        with open(os.path.join(FILES, f"{ENTRY_BASE + slot:04d}.bin"), "rb") as f:
            return f.read()
    sec, size = _res(slot)
    with open(DISC, "rb") as f:
        f.seek(sec * 2048)
        return f.read(size)


def slot_path(slot):
    return os.path.join(MODS, f"{ENTRY_BASE + slot:04d}.bin")


def load(slot, path=None):
    """a slot's script: the edited file (path, default mods/<entry>.bin) when there is one, else the disc's"""
    path = path or slot_path(slot)
    if os.path.exists(path):
        with open(path, "rb") as f:
            return parse(f.read())
    return parse(disc_bytes(slot))


def save(slot, ms):
    """Scrive mods/<entry>.bin. Se lo script è più corto dell'originale viene
    paddato (la lettura è cappata dalla size di tabella SYS); se è più lungo
    la tabella SYS va aggiornata: lo fa sync_restable() alla build."""
    os.makedirs(MODS, exist_ok=True)
    out = serialize(ms)
    size = len(disc_bytes(slot))
    if len(out) < size:
        out += b"\0" * (size - len(out))
    with open(slot_path(slot), "wb") as f:
        f.write(out)
    return slot_path(slot)


def sync_restable():
    """Allinea le size della tabella risorse in SYS.BIN agli script moddati
    più lunghi dell'originale (SYS.BIN è un file proprio della ISO; OVERLAY.DAT
    è solo un indice da 512B). Idempotente, derivato dai mods. Ritorna la
    lista delle missioni patchate (serve riavvio pieno dell'emulatore: la
    tabella vive in RAM dal boot)."""
    grown = []
    for sl in range(54):
        mod = os.path.join(MODS, f"{ENTRY_BASE + sl:04d}.bin")
        if os.path.exists(mod):
            n = os.path.getsize(mod)
            row = struct.unpack_from("<II", open(SYS_BIN, "rb").read(),
                                     0x800450e4 - 0x80038f80 + (0x22f + sl) * 8)
            if n > row[1]:
                grown.append((sl, n))
    if not grown:
        return []
    tab_off = 0x800450e4 - 0x80038f80
    d = bytearray(open(SYS_BIN, "rb").read())
    for sl, n in grown:
        struct.pack_into("<I", d, tab_off + (0x22f + sl) * 8 + 4, n)
    open(SYS_BIN, "wb").write(d)
    return [m for m, _ in grown]
