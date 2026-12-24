#!/usr/bin/env python3
"""
tb_pld.py - the point lists of a level's PLD (docs/FORMATS.md, "PLD"), read and written for the editor.

    s1   finale spots             [[x, z], ...]
    s2   hidden weapon crates     [[x, z, which], ...]
    s12  timed power-up points    [[x, z], ...]   (each one's timer: LEVELS.BIN, timers() / set_timers())
    s14  computer buddies' forward posts, s15 their home posts   [[x, z], ...]
    s16  routes of the placed units   [{"loop": bool, "pts": [[x, z], ...]}, ...]

x and z are the file's own values: world units from the middle of the map, 512 a tile, as u16 (tile = 32 + s16 / 512).
A list that did not change is left as it is, byte for byte, and so is each record of a changed one that was there
before (the game's files keep leftovers in fields it never reads).
"""
import math
import struct

# section -> (record size, where x, z and (s2) the weapon choice are in it, most records the editor lets you make)
POINTS = {1: (8, (0, 4), 32), 2: (8, (0, 4, 6), 32), 12: (4, (0, 2), 32), 14: (8, (0, 4), 64), 15: (8, (0, 4), 64)}
MAX_ROUTES = 10        # the engine's own table of routes has 10 places
MAX_WAYPOINTS = 128
NO_WAY = 46340         # the "distance" from the last point back to the first of a route that is not a loop
LEVEL_TIMERS = 0x64    # in a LEVELS.BIN map record: u32 how many timers, u32 the first one
MAX_TIMERS = 32
MAX_ITEMS = 15         # a timer's choice of items: the engine keeps their count and 15 pointers, 64 bytes


def s16(v):
    return v - 65536 if v >= 32768 else v


def offsets(d):
    """the 17 sections' offsets (from byte 8) and the end"""
    return list(struct.unpack_from("<17I", d, 8)) + [len(d) - 8]


def section(d, i):
    o = offsets(d)
    return bytes(d[o[i] + 8:o[i + 1] + 8])


def replace(d, i, data):
    """section i becomes data (d: bytearray); the ones after it move"""
    o = offsets(d)
    delta = len(data) - (o[i + 1] - o[i])
    d[o[i] + 8:o[i + 1] + 8] = data
    struct.pack_into("<17I", d, 8, *[v + delta if k > i else v for k, v in enumerate(o[:17])])


def _records(sec, size):
    if len(sec) < 4:
        return []
    n, = struct.unpack_from("<I", sec, 0)
    if 4 + n * size > len(sec):
        return []
    return [sec[4 + k * size:4 + (k + 1) * size] for k in range(n)]


def points(d, i):
    size, at, _ = POINTS[i]
    return [[struct.unpack_from("<H", r, a)[0] for a in at] for r in _records(section(d, i), size)]


def _raw_routes(sec):
    """[(open flag, the waypoints' bytes)]"""
    if len(sec) < 4:
        return []
    n, = struct.unpack_from("<I", sec, 0)
    o, out = 4, []
    for _ in range(n):
        if o + 8 > len(sec):
            return []
        flag, m = struct.unpack_from("<2I", sec, o)
        if o + 8 + m * 12 > len(sec):
            return []
        out.append((flag, sec[o + 8:o + 8 + m * 12]))
        o += 8 + m * 12
    return out


def _route(flag, raw):
    return {"loop": not flag, "pts": [list(struct.unpack_from("<2H", raw, k)) for k in range(0, len(raw), 12)]}


def routes(d):
    return [_route(f, raw) for f, raw in _raw_routes(section(d, 16))]


def outlines(d):
    """s7, the obstacles' outlines, to look at: [{"loop", "pts"}]. The same records as the routes', without the flag:
    an outline is open when its last point's distance is NO_WAY."""
    sec, o, out = section(d, 7), 4, []
    if len(sec) < 4:
        return []
    for _ in range(struct.unpack_from("<I", sec, 0)[0]):
        if o + 4 > len(sec):
            return []
        m, = struct.unpack_from("<I", sec, o)
        raw = sec[o + 4:o + 4 + m * 12]
        if len(raw) < m * 12:
            return []
        out.append(_route(m and struct.unpack_from("<I", raw, m * 12 - 4)[0] == NO_WAY, raw))
        o += 4 + m * 12
    return out


def half_tiles(d, side=64):
    """s13, where the special parachuted crate can fall: [[tile x, tile z], ...] (empty in every level of the game)"""
    return [[(v % (2 * side) + 0.5) / 2, (v // (2 * side) + 0.5) / 2]
            for v in (struct.unpack("<H", r)[0] for r in _records(section(d, 13), 2))]


def _u16(v, what):
    v = int(v)
    if not -32768 <= v <= 65535:
        raise ValueError(f"{what}: {v} is off the map")
    return v & 0xffff


def make_points(old, i, recs):
    """section i with these records (old: its bytes now)"""
    size, at, most = POINTS[i]
    if len(recs) > most:
        raise ValueError(f"s{i}: {len(recs)} points, at most {most}")
    known = {}
    for r in _records(old, size):
        known.setdefault(tuple(struct.unpack_from("<H", r, a)[0] for a in at), r)
    out = bytearray(struct.pack("<I", len(recs)))
    for r in recs:
        if len(r) != len(at):
            raise ValueError(f"s{i}: a point has {len(at)} values")
        v = tuple(_u16(x, f"s{i}") for x in r)
        if i == 2 and v[2] > 9:
            raise ValueError(f"s2: weapon choice {v[2]} (0 to 9)")
        if v in known:
            out += known[v]
        else:
            b = bytearray(size)
            for a, x in zip(at, v):
                struct.pack_into("<H", b, a, x)
            out += b
    return bytes(out)


def _waypoints(loop, pts):
    """A route's 12-byte records as the game's own files have them: x, z, a direction and the distance to the next
    point. The direction is the mean of the outward normals of the two sides that meet there (4096 = 1), and in a route
    that is not a loop just x and z over 256; its last point has NO_WAY to go."""
    def side(a, b):
        dx, dz = s16((b[0] - a[0]) & 0xffff), s16((b[1] - a[1]) & 0xffff)
        n = math.hypot(dx, dz)
        return (dz / n, -dx / n, n) if n else (0.0, 0.0, 0.0)
    x0, z0 = pts[0]
    rel = [(s16((x - x0) & 0xffff), s16((z - z0) & 0xffff)) for x, z in pts]
    area = sum(rel[k - 1][0] * rel[k][1] - rel[k][0] * rel[k - 1][1] for k in range(len(rel)))
    turn = -2048 if area < 0 else 2048
    out = bytearray()
    for k, p in enumerate(pts):
        to, frm = side(p, pts[(k + 1) % len(pts)]), side(pts[k - 1], p)
        if loop:
            a, b, far = int((to[0] + frm[0]) * turn), int((to[1] + frm[1]) * turn), int(to[2])
        else:
            a, b, far = s16(p[0]) >> 8, s16(p[1]) >> 8, int(to[2]) if k < len(pts) - 1 else NO_WAY
        out += struct.pack("<2H2hI", p[0], p[1], a, b, far)
    return bytes(out)


def make_routes(old, recs):
    """section 16 with these routes (old: its bytes now)"""
    if len(recs) > MAX_ROUTES:
        raise ValueError(f"{len(recs)} routes: the game has room for {MAX_ROUTES}")
    known = {}
    for flag, raw in _raw_routes(old):
        r = _route(flag, raw)
        known.setdefault((r["loop"], tuple(map(tuple, r["pts"]))), (flag, raw))
    out = bytearray(struct.pack("<I", len(recs)))
    for k, r in enumerate(recs):
        pts = [tuple(_u16(v, "route") for v in p[:2]) for p in r["pts"]]
        loop = bool(r.get("loop"))
        if not 1 <= len(pts) <= MAX_WAYPOINTS:
            raise ValueError(f"route {k + 1}: {len(pts)} points (1 to {MAX_WAYPOINTS})")
        flag, raw = known.get((loop, tuple(pts))) or (0 if loop else 1, _waypoints(loop, pts))
        out += struct.pack("<2I", flag, len(pts)) + raw
    return bytes(out)


def apply(d, edits):
    """The point lists of a save (keys "s1", "s2", "s12", "s14", "s15", "s16") into d, the PLD (bytearray)"""
    for i in POINTS:
        if f"s{i}" in edits:
            recs = [[_u16(v, f"s{i}") for v in r] for r in edits[f"s{i}"]]
            if recs != points(d, i):
                replace(d, i, make_points(section(d, i), i, recs))
    if "s16" in edits:
        want = [{"loop": bool(r.get("loop")), "pts": [[_u16(v, "route") for v in p[:2]] for p in r["pts"]]}
                for r in edits["s16"]]
        if want != routes(d):
            replace(d, 16, make_routes(section(d, 16), want))


# ---- the timed power-ups' timers: LEVELS.BIN ----
# After the map records: u32 timers, u32 items, the timers (28 bytes), the items (u32 toy numbers), u32 crate zone
# rows, the rows (40 bytes) to the end of the file. A map's record has its number of timers and the first one's index;
# its timers' items follow each other from the first timer's first item. An index past the table reaches what is
# after it, so a map's own timers go to the end of the file, as its crate zones' rows do: nothing else moves.

def _tables(lv):
    nrec, = struct.unpack_from("<H", lv, 0)
    tab = 4 + nrec * 0x80
    n1, n2 = struct.unpack_from("<2I", lv, tab)
    return nrec, tab + 8, tab + 8 + n1 * 28, tab + 12 + n1 * 28 + n2 * 4   # records, timers, items, zone rows


def timers(lv, mission):
    """a map's power-up timers: [{"once", "every", "start", "end", "items"}], seconds as the file has them"""
    nrec, t_at, i_at, _ = _tables(lv)
    if not 0 <= mission < nrec:
        return []
    count, first = struct.unpack_from("<2I", lv, 4 + mission * 0x80 + LEVEL_TIMERS)
    out, item = [], None
    for k in range(min(count, MAX_TIMERS)):
        o = t_at + (first + k) * 28
        if o + 28 > len(lv):
            break
        once, every, start, end, _pts, item0, n = struct.unpack_from("<7I", lv, o)
        item = item0 if item is None else item
        if i_at + (item + n) * 4 > len(lv):
            break
        out.append({"once": bool(once), "every": every, "start": start, "end": end,
                    "items": [v & 0xffff for v in struct.unpack_from(f"<{n}I", lv, i_at + item * 4)]})
        item += n
    return out


def check_timer(t):
    v = [int(t[k]) for k in ("every", "start", "end")]
    items = [int(x) for x in t["items"]]
    if not all(0 <= x <= 36000 for x in v):
        raise ValueError("power-up: seconds go from 0 to 36000")
    if v[2] and v[2] < v[1]:
        raise ValueError("power-up: it ends before it starts")
    if not 1 <= len(items) <= MAX_ITEMS or not all(0 <= x < 180 for x in items):
        raise ValueError(f"power-up: 1 to {MAX_ITEMS} items")
    if t.get("once") and not v[1]:   # at 0 the engine takes "ends when it starts" for "never ends"
        v[1] = 1
    return {"once": bool(t.get("once")), "every": v[0], "start": v[1], "end": v[2], "items": items}


def set_timers(lv, mission, rows):
    """lv (bytes) with these timers for the map, or lv itself when they are the ones it has"""
    rows = [check_timer(t) for t in rows]
    if len(rows) > MAX_TIMERS:
        raise ValueError(f"{len(rows)} power-ups, at most {MAX_TIMERS}")
    if rows == timers(lv, mission):
        return bytes(lv)
    nrec, t_at, i_at, z_at = _tables(lv)
    if not 0 <= mission < nrec:
        raise ValueError(f"no map {mission} in LEVELS.BIN")
    d = bytearray(lv)
    count, first = struct.unpack_from("<2I", d, 4 + mission * 0x80 + LEVEL_TIMERS)
    now, n1 = timers(lv, mission), (i_at - t_at) // 28
    if rows and first >= n1 and [len(t["items"]) for t in now] == [len(t["items"]) for t in rows]:
        item, = struct.unpack_from("<I", d, t_at + first * 28 + 20)   # this map's own rows from an earlier save
        for k, t in enumerate(rows):
            struct.pack_into("<4I", d, t_at + (first + k) * 28, t["once"], t["every"], t["start"], t["end"])
            struct.pack_into(f"<{len(t['items'])}I", d, i_at + item * 4, *t["items"])
            item += len(t["items"])
        return bytes(d)
    first = 0
    if rows:
        while (len(d) - t_at) % 28:
            d += b"\0\0\0\0"
        first = (len(d) - t_at) // 28
        item = (len(d) + 28 * len(rows) - i_at) // 4
        for t in rows:
            d += struct.pack("<7I", t["once"], t["every"], t["start"], t["end"], 1, item, len(t["items"]))
            item += len(t["items"])
        for t in rows:
            d += struct.pack(f"<{len(t['items'])}I", *t["items"])
        while (len(d) - z_at) % 40:   # the zones' rows a later save adds start at the end of the file
            d += b"\0\0\0\0"
    struct.pack_into("<2I", d, 4 + mission * 0x80 + LEVEL_TIMERS, len(rows), first)
    return bytes(d)
