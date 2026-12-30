"""A drawn level as the game's seven files, and the .tbmap package they go in (docs/TBMAP_FORMAT.md)."""
import json
import math
import os
import struct
import sys
import zipfile

import numpy as np

sys.path.insert(0, os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
import tb_padart  # noqa: E402
import tb_toys  # noqa: E402
import tb_walls  # noqa: E402
from tb_paths import DATA  # noqa: E402

from . import objectives  # noqa: E402
from .extras import TURRETS  # noqa: E402
from .level import BLOCKED, draw, one, read, steep, uv_bytes  # noqa: E402
from . import size as SZ

AUTO = {b for _, b in TURRETS.values()}
PLAIN = bytes.fromhex("80808000") * 4      # the four corners' colours, the same on every tile of every level


def _w(tile):
    """a place in tiles as the .PLD has it: 512 to a tile, from the middle"""
    return max(-32768, min(32767, round((tile - SZ.M) * 512)))


def pnd(canvas, kit):
    lv = kit.level
    out = bytearray(lv.pnd[:4] + struct.pack("<2H", len(lv.models), len(canvas.props)) + (lv.pnd[8:12] if SZ.N == 64 else struct.pack("<2H", SZ.N + 1, SZ.N + 1)))
    out += lv.pnd[12:12 + len(lv.models) * 32]
    number = {}
    for i, m in enumerate(lv.models):
        number.setdefault(m, i)
    for p in canvas.props:
        r1 = p.yaw - (1 << 32) if p.yaw >= 1 << 31 else p.yaw
        out += struct.pack("<I4h2i", number[p.model], round(p.x * 8), round(p.alt), round((SZ.N - p.z) * 8), p.profile, r1, p.r2)
    out += struct.pack("<H", len(canvas.turrets))
    for t in canvas.turrets:
        out += struct.pack("<10H", *_turret(t))
    h = canvas.height
    out += h.astype("<i2").tobytes()
    turned_split = abs(h[:-1, :-1] - h[1:, 1:]) > abs(h[:-1, 1:] - h[1:, :-1])
    frames, start, moves = [], {}, []
    for r in range(SZ.N):
        for c in range(SZ.N):
            look, turn = int(canvas.look[r, c]), tuple(int(v) for v in canvas.turn[r, c])
            out += _picture(look, turn) + PLAIN + struct.pack("<I", 3 if turned_split[r, c] else 0)
            if look in kit.motion:
                kind, ticks, steps = kit.motion[look]
                if (look, turn) not in start:
                    start[look, turn] = len(frames)
                    frames += [_picture(k, tuple(rel[t] for t in turn)) + bytes.fromhex("80808000") for k, rel in steps]
                moves.append(struct.pack("<8H", r * SZ.N + c, kind, 0, ticks, len(steps), 0, start[look, turn], 0))
    out += canvas.surface[::-1].tobytes()
    out += struct.pack("<h", len(frames)) + b"".join(frames) + struct.pack("<H", len(moves)) + b"".join(moves)
    return out + lv.tail


def _picture(look, turn):
    return uv_bytes((look >> 8 & 255) * 64, (look >> 16) * 64, turn) + bytes([look & 255])


def _turret(t):
    raw = list(t.raw)
    raw[2], raw[3], raw[4], raw[7] = round(t.x * 8), round(t.alt) & 0xffff, round((SZ.N - t.z) * 8), t.yaw
    return raw


def pld(canvas, kit, outlines):
    def points(places, *more):
        return struct.pack("<I", len(places)) + b"".join(
            struct.pack("<4h", _w(p[0]), 0, _w(p[1]), p[2] if len(p) > 2 else 0) for p in places)
    s = list(kit.level.sec)
    # a pad's record is its picture's middle, half a tile up and to the left (level.py reads it the same way), three
    # quarters for a pad of 3 x 3 crates
    corner = canvas.pad / 4
    pads = kit.level.sec[0][8:12] if len(kit.level.sec[0]) >= 12 else struct.pack("<2h", 0, 0)
    s[0] = struct.pack("<I", len(canvas.pads)) + b"".join(
        struct.pack("<2h", _w(x - corner), _w(z - corner)) + pads for x, z in canvas.pads)
    s[1], s[2] = points(canvas.finale), points(canvas.hidden)
    s[3] = struct.pack("<I", len(canvas.zones))
    for zone in canvas.zones:
        cells = sorted(r * 2 * SZ.N + c for r, c in zone)
        s[3] += struct.pack(f"<I{len(cells)}H", len(cells), *cells) + b"\0\0" * (len(cells) & 1)
    s[4] = s[13] = s[16] = struct.pack("<I", 0)
    s[10] = struct.pack("<I", len(canvas.tunnels)) + b"".join(
        struct.pack("<2H4h", to, flags, *(round(v * 2) for v in (x0, z0)), *(round(v * 2) - 1 for v in (x1, z1))) for to, flags, x0, z0, x1, z1 in canvas.tunnels)
    s[6] = struct.pack("<2H", 0, 1)            # no units of the story
    if canvas.pens:
        s[6], s[16] = objectives.animals(kit, canvas.pens), objectives.route_bytes(canvas.route)
    s[7] = outlines
    s[12] = struct.pack("<I", len(canvas.powerups)) + b"".join(struct.pack("<2h", _w(x), _w(z)) for x, z in canvas.powerups)
    s[14], s[15] = points(canvas.posts), points(canvas.homes)
    at, table = 17 * 4, []
    for x in s:
        table.append(at)
        at += len(x)
    return kit.level.pld[:8] + struct.pack("<17I", *table) + b"".join(s)


def ways(height, surface, pads):
    """(the .PTH's cells, the .CL2, PLD block 7). Only the slopes are no-go: on a no-go cell lava burns nobody. The lines
    round the lava turn the computer's units away"""
    walk = (np.repeat(np.repeat(steep(height), 2, 0), 2, 1) * BLOCKED | surface & 15).astype(np.uint8)
    seeds = [(int(x * 2), int(z * 2)) for x, z in pads]
    with tb_walls.sized(SZ.N):
        cl2, outlines, _ = tb_walls.walls_build(walk.tobytes(), seeds, tb_walls.heights_ram(height.ravel().tolist()))
        return (walk, *tb_walls.with_lines(cl2, outlines, tb_walls.burning_lines(walk.tobytes())))


def files(canvas, kit):
    """{the seven files' names: bytes}, in the game's order"""
    lv = kit.level
    walk, cl2, outlines = ways(canvas.height, canvas.surface, canvas.pads)
    place = pld(canvas, kit, outlines)
    ground = pnd(canvas, kit)
    art, atlas = tb_padart.PadArt(lv.pnd, lv.pld), bytearray(read(one(lv.folder, ".TIM")))
    if canvas.pad == 3:
        tb_padart.enlarge(art, atlas, ground, True)
    tb_padart.settle_pads(ground, place, art, side=SZ.N)
    path = one(lv.folder, ".PTH")
    n = lv.name
    return {n + ".TIM": bytes(atlas), "TIM.BND": read(os.path.join(lv.folder, "TIM.BND")),
            "MDL.BND": read(os.path.join(lv.folder, "MDL.BND")), n + ".PLD": place, n + ".PND": bytes(ground),
            n + ".CL2": cl2, n + ".PTH": walk.tobytes() + read(path)[128 * 128:]}


# what falls in a crate zone (docs/FORMATS.md, "Crate zones"), in game ticks: as in most of the game's battles, red
# crates at once and then steadily; the zone everybody fights for has the blue ones too
HOME_ZONE = [4, 0, 0, 0, -30, 0, 90, 0, 5, 0]
MIDDLE_ZONE = [6, 0, 0, 900, -30, -30, 75, 900, 6, 1]
RATE, MOST = 6, 8               # where a row has the wait between crates and the most that lie there; the next one is for blue crates


def zone_rows(canvas, pace=1):
    """pace: times the wait between crates; the shorter it is, the more of them lie there at once"""
    rows = []
    for zone in canvas.zones:
        z, x = np.mean(zone, 0) / 2 + .25
        rows.append(list(MIDDLE_ZONE if abs(x - SZ.M) + abs(z - SZ.M) < 6 else HOME_ZONE))
    if rows and MIDDLE_ZONE not in rows:                    # none in the middle: every zone has some
        rows = [HOME_ZONE[:3] + [1500, -30, -30, 90, 1500, 5, 1] for _ in rows]
    if pace != 1:
        for r in rows:
            r[RATE], r[RATE + 1] = round(r[RATE] * pace), round(r[RATE + 1] * pace)
            r[MOST], r[MOST + 1] = round(r[MOST] / pace ** .5), math.ceil(r[MOST + 1] / pace ** .5)
    return rows


def room(mission):
    """the teams the game has first units for on a map (DAT 956, as on the disc: a .tbmap does not carry it)"""
    with open(os.path.join(DATA, "dat_estratto/raw/0956.bin"), "rb") as f:
        f.seek(8 + mission * 8)
        return struct.unpack("<I", f.read(4))[0]


def base_for(world, teams):
    """the BATTLE SELECT map that lends its battles and music: the world's first with room for the teams"""
    maps = [world.base] + [e - 512 for e in world.entries]
    return next((n for n in maps if room(n) >= teams), world.base)


TOYS_OF = {"woods": ("WOOD", "FOREST"), "snow": ("SNOW", "ICE")}      # words of the names of a world's sets of toys


def recipes(canvas, kit, base, small=None):
    """what the 12 piles of pads of 3 x 3 crates build: small or the world's own set of toys and, for the bigger piles, others of
    the game's; no vehicle among those when a battle would have more than its 8"""
    sets, toys = tb_toys.battle_sets(kit.data), tb_toys.catalog(kit.data)
    words = TOYS_OF.get(kit.world.name, (kit.world.name.upper(),))
    n = next((i for i, s in enumerate(sets) if any(w in s["name"].upper() for w in words)), 0)
    small, more = small or sets[n]["pairs"], tb_toys.bigger_piles(sets, toys)[n]
    with open(os.path.join(kit.data, "0955", "LEVELS.BIN"), "rb") as f:
        own = struct.unpack_from("<2H", f.read(), 4 + base * 0x80 + 0x7c)
    built = [t for p in small + more[:6] for t in p] + [t for t in own if t < len(toys)]
    vehicles = sum(toys[t]["vehicle"] for t in built) + len({(t.kind, t.raw[9]) for t in canvas.turrets})
    return small + more[:5] + [more[5] if vehicles <= 8 else more[6]]


def package(canvas, kit, path, name, author, ident, description="", goal="deathmatch", plan=None):
    """plan: the one it was built from, for the rules it has of its own (docs/LEVELGEN.md)"""
    plan = plan or {}
    toys = plan.get("toys")
    man = {"format": 2, "id": ident, "version": "1.0.0", "name": name, "author": author, "description": description,
           "base": base_for(kit.world, len(canvas.pads)), "battles": [{"type": goal, "players": len(canvas.pads)}],
           "zones": zone_rows(canvas, plan.get("pace", 1)), "graphics": "sd"}
    if plan.get("buddies"):
        man["buddies"] = plan["buddies"]
    if toys:
        man["crates"] = toys
    if canvas.pad == 3:
        man["pad_size"], man["crates"] = 3, recipes(canvas, kit, man["base"], toys)
    if canvas.timers:
        man["powerups"] = canvas.timers
    if any(v >= 0 for v in canvas.items):
        man["hidden"] = canvas.items
    if kit.entry - 512 != man["base"]:
        man["made_from"] = kit.entry - 512
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED) as z:
        z.writestr("manifest.json", json.dumps(man, indent=2, ensure_ascii=False))
        for n, d in files(canvas, kit).items():
            z.writestr("level/" + n, bytes(d))
        if goal != "deathmatch" or plan.get("black"):
            z.writestr(f"rules/{goal}.bin", objectives.script(kit, canvas, goal, plan.get("black", 0), plan.get("worth", 1)))
    return man


TEAMS = ((40, 80, 255), (230, 30, 30), (20, 160, 20), (240, 220, 0), (150, 90, 230), (255, 130, 190), (140, 85, 45), (60, 210, 225),
         (240, 130, 30), (230, 40, 170), (120, 25, 60), (20, 90, 60))


def dots(side):
    """how many dots a tile has in the picture of a map that is kept: a whole part of the 64 that the game draws one with,
    and as many as keep the picture within 2048 dots a side"""
    return next(n for n in (32, 16, 8) if n * side <= 2048)


def preview(canvas, kit, scale=16):
    """a picture from above: the ground with the bases (team colours), crate zones (pink), objects (dots) and special things
    (letters: T turret, A one that fires by itself, V vehicle, J launch pad and L where it throws, P power-up, I item)"""
    from PIL import Image, ImageDraw, ImageFont
    d = pnd(canvas, kit)
    at = 12 + len(kit.level.models) * 32 + len(canvas.props) * 20 + 2 + 20 * len(canvas.turrets) + (SZ.N + 1) * (SZ.N + 1) * 2
    tiles = np.frombuffer(d, np.uint8, SZ.N * SZ.N * 28, at).reshape(SZ.N, SZ.N, 28)
    im = Image.fromarray(draw(tiles, kit.level.cluts, kit.level.px, canvas.height, scale))
    pen = ImageDraw.Draw(im)

    def dot(x, z, r, **how):
        pen.ellipse([(x - r) * scale, (z - r) * scale, (x + r) * scale, (z + r) * scale], **how)
    for zone in canvas.zones:
        z, x = np.min(zone, 0) * scale / 2
        z2, x2 = (np.max(zone, 0) + 1) * scale / 2
        pen.rectangle([x, z, x2, z2], outline=(255, 0, 255), width=2)
    for i, (x, z) in enumerate(canvas.pads):
        half = canvas.pad / 2
        pen.rectangle([(x - half) * scale, (z - half) * scale, (x + half) * scale, (z + half) * scale], fill=TEAMS[i % len(TEAMS)], outline=(255, 255, 255))
    for p in canvas.props:
        name = p.model.lower()
        home = name.startswith("bse")
        dot(p.x, p.z, .5 if home else .3, outline=(0, 0, 0), fill=(255, 60, 0) if home else (255, 255, 255) if "flag" in name else (0, 255, 255))
    def mark(x, z, letter, fill):
        dot(x, z, .75, fill=fill, outline=(0, 0, 0), width=max(scale // 12, 1))
        pen.text((x * scale, z * scale), letter, fill=(0, 0, 0), anchor="mm", font=ImageFont.load_default(scale))
    for i, (to, flags, x0, z0, x1, z1) in enumerate(canvas.tunnels):
        if flags >> 8 and to < len(canvas.tunnels):
            a = canvas.tunnels[to]
            pen.line([(x0 + x1) / 2 * scale, (z0 + z1) / 2 * scale, (a[2] + a[4]) / 2 * scale, (a[3] + a[5]) / 2 * scale], fill=(255, 150, 0), width=max(scale // 8, 1))
            mark((a[2] + a[4]) / 2, (a[3] + a[5]) / 2, "L", (255, 210, 130))
            mark((x0 + x1) / 2, (z0 + z1) / 2, "J", (255, 150, 0))
    for t in canvas.turrets:
        a = (t.yaw / 4096) * math.tau
        pen.line([t.x * scale, t.z * scale, (t.x + 2 * math.sin(a)) * scale, (t.z - 2 * math.cos(a)) * scale], fill=(0, 0, 0), width=max(scale // 5, 1))
        letter = "V" if t.raw[9] else "A" if t.kind in AUTO else "T"
        mark(t.x, t.z, letter, {"V": (120, 220, 255), "A": (255, 80, 80), "T": (255, 255, 255)}[letter])
    for places, letter, fill in ((canvas.powerups, "P", (90, 230, 120)), (canvas.hidden, "I", (230, 160, 255))):
        for p in places:
            mark(*p[:2], letter, fill)
    for x, z in canvas.points:
        dot(x, z, 1, outline=(255, 0, 0), width=3)
    return im
