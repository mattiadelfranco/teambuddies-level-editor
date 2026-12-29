"""A plan made into a level. The plan says what goes where in plain words (docs/LEVELGEN.md); everything about how it
looks, and every rule that keeps it playable, is here and in canvas.py."""
import copy
import math
from collections import Counter

import numpy as np

from . import extras, objectives, shapes
from .canvas import ALL, FREE, KEPT, PIECE, TAKEN, Canvas, grow, moved, turned, yaw  # noqa: F401
from .exact import atan2, cos, hypot, power, sin
from .kit import DEEP
from .pieces import grounds, label
from . import size as SZ

WET = {1, 3, 4, 5, 7}        # surfaces: ice, water, lava, mud, poison
TREES = ("tree", "willow", "fungus", "cactus", "palm")
ROCKS = ("rock", "trunk", "snowbud", "pot_", "needle", "statue", "lantern", "totem")


class Failed(Exception):
    """the plan does not fit"""


class Builder:
    def __init__(self, kit, plan):
        SZ.set(plan.get("size", 64))       # before anything is measured: the canvas, the shapes, the walls
        self.kit, self.plan = kit, plan
        self.rng = np.random.default_rng(plan.get("seed", 0))
        self.folds = plan.get("symmetry", 2)
        self.goal = plan.get("goal", "deathmatch")
        self.notes = []
        g = self._ground()
        self.canvas = Canvas(kit, g[0], g[1], self.rng)
        self.main = g

    # ------------------------------------------------------------- terrain --
    def wet(self, material):
        if material < 0:                                     # under a piece
            return True
        look = self.kit.fill.get(material, (material,))[0]
        q = self.kit.surface.get(look, (0,))
        r, g, b = (float(v) for v in self.kit.ground.colour[look])
        painted = b > r + 60 and b > g + 40                  # some of the farm's ponds are only drawn, not wet
        return painted or Counter(v & 15 for v in q).most_common(1)[0][0] in WET

    def _ground(self):
        """what the map stands on: the kit's widest dry ground"""
        dry = [g for g in grounds(self.kit.ground) if not self.wet(g[0])]
        want = self.plan.get("ground", 0)
        return dry[min(want, len(dry) - 1)][:2]

    def bands(self, kind, material):
        """[(band, side the region takes, weight)] for a kind of region on this material"""
        out = []
        for b in self.kit.bands:
            for side, outer, inner in (("high", b.low, b.high), ("low", b.high, b.low)):
                if outer != material or inner not in self.kit.fill:
                    continue
                wet = self.wet(inner)
                fits = {"hill": side == "high" and b.rise >= DEEP and not wet,
                        "plateau": side == "high" and 4 <= b.rise < DEEP and not wet,
                        "hollow": side == "low" and 4 <= b.rise < DEEP and not wet and b.low != b.high,
                        "patch": b.rise < 4 and not wet and b.low != b.high,
                        "water": wet and b.rise < DEEP}[kind]
                if fits:
                    out.append((b, side, b.uses))
        return out

    def region(self, s):
        if s["kind"] == "hill" and s.get("shape") in ("round", "square", "blob"):    # the game's hills are never broad
            w, h = s["size"]
            s = dict(s, shape="blob", size=[w, h] if min(w, h) <= 9 else [w, 8] if w >= h else [8, h])
        if s.get("shape") == "outline":
            every = [o for o in self.kit.outlines if o.mask.sum() > 60 and (s["kind"] == "hill") == (o.rise >= DEEP)]
            if not every:
                return np.zeros((SZ.N + 1, SZ.N + 1), bool)
            mask = every[int(s.get("pick", 0) * len(every)) % len(every)].mask
        else:
            mask = shapes.from_plan(s, self.rng)
        mask = shapes.around(mask, self.folds)
        return self.draw(s["kind"], mask, s)

    def alike(self, mask):
        """one half (or quarter) of an outline, turned: so it is the same for everyone"""
        if self.folds == 1:
            return mask
        keep = shapes.Z >= SZ.M if self.folds == 2 else (shapes.X + shapes.Z >= SZ.N) & (shapes.X >= shapes.Z)
        return shapes.smooth(shapes.around(mask & keep, self.folds))

    def draw(self, kind, mask, s=()):
        s = dict(s)
        under = Counter(self.canvas.at[mask & (self.canvas.at >= 0)].tolist()).most_common()
        for material, n in under[:2]:
            found = self.bands(kind, material)
            if not found:
                continue
            i = s.get("edge")
            if i is not None:
                band, side, _ = found[i % len(found)]
            else:
                w = np.array([f[2] for f in found], float)
                band, side, _ = found[self.rng.choice(len(found), p=w / w.sum())]
            got = self.canvas.region(mask, band, side)
            if got.any():
                if kind == "hill":
                    self.canvas.bumps(got, (-4, 0, 0, 0, 4))
                return got
        return np.zeros((SZ.N + 1, SZ.N + 1), bool)

    # ------------------------------------------------------------ copies ---
    def orbit(self, x, z):
        return [shapes.turn_place(x, z, k, self.folds) for k in range(self.folds)]

    def flat(self, x, z, r):
        """is the ground level, of one material and unused within r tiles of a place"""
        c = self.canvas
        r0, r1, c0, c1 = math.floor(z - r), math.ceil(z + r), math.floor(x - r), math.ceil(x + r)
        if r0 < 0 or c0 < 0 or r1 > SZ.N or c1 > SZ.N:
            return False
        h, m = c.height[r0:r1 + 1, c0:c1 + 1], c.at[r0:r1 + 1, c0:c1 + 1]
        return bool((h == h[0, 0]).all() and (m == m[0, 0]).all() and (c.use[r0:r1, c0:c1] == FREE).all()
                    and not self.wet(int(m[0, 0])))

    def near(self, x, z, r, reach=8, away=(), step=1, half=0):
        """the nearest place to (x, z), a tile corner (half .5: a tile's middle), with level ground around it"""
        best = None
        for dz in np.arange(-reach, reach + 1, step):
            for dx in np.arange(-reach, reach + 1, step):
                a, b = round(x - half) + half + dx, round(z - half) + half + dz
                d = hypot(dx, dz)
                if (best is None or d < best[0]) and d <= reach and all(hypot(a - p, b - q) > n for p, q, n in away) \
                        and self.flat(a, b, r):
                    best = d, float(a), float(b)
        return best and best[1:]

    def keep(self, x, z, r):
        c = self.canvas
        zz, xx = np.mgrid[:SZ.N, :SZ.N] + .5
        near = (xx - x) ** 2 + (zz - z) ** 2 <= r * r
        c.use[near & (c.use == FREE)] = KEPT

    # -------------------------------------------------------------- bases --
    def bases(self):
        c = self.canvas
        want = self.plan["bases"]
        teams = self.plan.get("teams", len(want) * self.folds)
        c.pad = self.plan.get("pads", 2)
        big = (c.pad - 2) / 2                            # a pad of 3 x 3 crates has its middle on a tile's
        for x, z in want:
            spot = self.near(x, z, 3, half=big)
            if not spot:
                raise Failed(f"no level ground for a base near {x}, {z}")
            for p in self.orbit(*spot):
                c.pads.append(p)
                self.keep(*p, 3.2 + big)
        if len(c.pads) != teams:
            raise Failed(f"{len(c.pads)} bases for {teams} teams")
        if self.goal == "capture":                       # the largest thing first
            objectives.place_pens(self)
        for i in range(0, len(c.pads), self.folds):
            self.house(c.pads[i])
        if self.goal == "bombball":
            objectives.place_goals(self)
        order = self.rng.permutation(len(c.pads))
        c.pads = [c.pads[i] for i in order]
        c.pens = [c.pens[i] for i in order] if c.pens else []

    def models(self, *words):
        """[(model, record of STATICS.BIN, uses)] of this world's objects with one of these words in the name"""
        n = Counter()
        for level in self.kit.siblings:
            for p in level.props:
                if any(w in p.model.lower() for w in words) and p.model in self.kit.level.models:
                    n[p.model, p.profile, p.yaw & 0xffff, p.r2] += 1
        return n.most_common()

    def house(self, pad):
        """a team's house and flag, behind its pad as seen from the middle"""
        c = self.canvas
        x, z = pad
        back = atan2(z - SZ.M, x - SZ.M)
        houses, flags = self.models("bse_"), self.models("base_flag")
        spots = []
        for d in np.arange(5, 11.5, .5):
            for a in np.arange(-2, 2.01, .25):
                spots.append((abs(a) * 2 + abs(d - 6.5) * .4 + self.rng.uniform(0, .8), x + d * cos(back + a), z + d * sin(back + a)))
        for _, hx, hz in sorted(spots):
            hx, hz = float(round(hx)), float(round(hz))
            if not self.flat(hx, hz, 2):
                continue
            for p in self.orbit(hx, hz):                     # a plinth under it, when the world has one to give
                self.keep(*p, 0)
            mark = copy.deepcopy(c.use)
            got = self.draw("plateau" if self.rng.random() < .5 else "patch",
                            shapes.around(shapes.octagon(hx, hz, 2), self.folds)) if self.flat(hx, hz, 3) else None
            if got is None or not got.any():
                c.use = mark
            home = houses and (houses[0][0] if self.rng.random() < .7 else houses[self.rng.integers(len(houses))][0])
            quarter = round(atan2(z - hz, x - hx) / (math.pi / 2)) * 1024
            side = back + math.pi / 2
            flag = None
            for d in (3, 3.5, 4, 4.5, 5):
                for s in (1, -1):
                    for lean in (0, .6, -.6, 1.2, -1.2):
                        fx = (x * .35 + hx * .65) + d * cos(side + lean) * s
                        fz = (z * .35 + hz * .65) + d * sin(side + lean) * s
                        fx, fz = math.floor(fx) + .5, math.floor(fz) + .5
                        if flag is None and self.level_tile(fx, fz) and hypot(fx - x, fz - z) > 2.3 + c.pad / 4 and hypot(fx - hx, fz - hz) > 2:
                            flag = fx, fz
            if flag is None:
                continue
            fm, fp, fl, fr = flags[0][0]
            for k in range(self.folds):
                a = shapes.turn_place(hx, hz, k, self.folds)
                b = shapes.turn_place(*flag, k, self.folds)
                q = k * 4 // self.folds * 1024
                if home:                                     # one Bomb Ball map of the game has only the flags
                    c.prop(home[0], *a, home[1], quarter + q, *home[2:])
                c.prop(fm, *b, fp, q, fl, fr)
                self.keep(*a, 2.6)
                self.keep(*b, 1)
            return
        raise Failed("no room for a house")

    def level_tile(self, x, z):
        r, q = int(z), int(x)
        if not (0 <= r < SZ.N and 0 <= q < SZ.N):
            return False
        h = self.canvas.height[r:r + 2, q:q + 2]
        return bool((h == h[0, 0]).all() and self.canvas.use[r, q] not in (TAKEN, PIECE))

    # -------------------------------------------------------- crate zones --
    def crates(self):
        """where the crates fall: squares of 2 x 2 tiles, level and clear"""
        c = self.canvas
        away = [(x, z, 3.4 + c.pad / 2) for x, z in c.pads] + [(x, z, 5) for x, z in c.points]
        for x, z in self.plan.get("crates", []):
            middle = self.folds > 1 and abs(x - SZ.M) + abs(z - SZ.M) < 1
            spot = self.near(x, z, 1, 6, away)
            if middle:
                spot = (float(SZ.M), float(SZ.M)) if self.even(SZ.M, SZ.M, 1) and not self.wet(int(c.at[SZ.M, SZ.M])) else None
            if not spot:
                self.notes.append(f"no room for a crate zone near {x}, {z}")
                continue
            for px, pz in ([spot] if middle else self.orbit(*spot)):
                half = 2
                c.zones.append([(int(pz * 2) + a, int(px * 2) + b) for a in range(-half, half) for b in range(-half, half)])
                self.keep(px, pz, 2)
        if not c.zones:
            raise Failed("no crate zone fits")

    def even(self, x, z, r):
        h = self.canvas.height[int(z - r):int(z + r) + 1, int(x - r):int(x + r) + 1]
        return bool((h == h[0, 0]).all())

    # ------------------------------------------------------------- pieces --
    def place(self, piece, r, col, op, gap):
        """a piece and its copies; nothing happens when one of them has no room"""
        c = self.canvas
        h, w = turned(piece.piece.tiles, op).shape
        spots = [(r, col, op)]
        for k in range(1, self.folds):
            q = k * 4 // self.folds
            x, z = shapes.turn_place(col + w / 2, r + h / 2, k, self.folds)
            hh, ww = (w, h) if q % 2 else (h, w)
            kk = (op[0] + q) % 4, op[1]
            spots.append((round(z - hh / 2), round(x - ww / 2), kk))
        if len(set(s[:2] for s in spots)) < len(spots):          # on the middle: one copy, if it looks the same turned
            spots = spots[:1]
        if not all(c.fits(piece, *s, gap) for s in spots):
            return False
        before = {k: copy.copy(getattr(c, k)) for k in ("at", "height", "look", "turn", "use", "surface", "props",
                                                       "turrets", "zones", "hidden", "powerups", "placed", "jumps")}
        before = {k: v.copy() for k, v in before.items()}
        for s in spots:
            if not c.fits(piece, *s, gap):
                for k, v in before.items():
                    setattr(c, k, v)
                return False
            c.put(piece, *s)
        return True

    def usable(self, piece):
        p = piece.piece
        if objectives.belongs(p):
            return False
        return not piece.piece.edge and not piece.house and not p.zones and not p.turrets and not p.jumps \
            and not any("flag" in q.model.lower() or "goal" in q.model.lower() for q in p.props)

    def middle(self):
        """a landmark on the middle of the map: the largest piece that looks the same from both sides"""
        c = self.canvas
        found = []
        for p in self.kit.pieces:
            h, w = p.size
            if not self.usable(p) or p.flat or not 5 <= min(h, w) or max(h, w) > 20 or h % 2 or w % 2:
                continue
            t = p.piece.height
            same = abs(t - np.rot90(t, 2)).mean() < 1.2
            if self.folds == 4:
                same = same and h == w and abs(t - np.rot90(t)).mean() < 1.2
            if same:
                found.append((p.area * self.rng.uniform(.4, 1), p))
        for _, p in sorted(found, key=lambda t: -t[0]):
            h, w = p.size
            if self.place(p, SZ.M - h // 2, SZ.M - w // 2, (0, False), 1):
                return p
        return None

    def furnish(self, cover, smallest=6, most=26):
        """ponds, hills, buildings... until they cover this share of the map; at most `most` kinds"""
        c = self.canvas
        solid = [p for p in self.kit.pieces if self.usable(p) and not p.flat and p.area >= smallest]
        if not solid:
            return
        names = Counter(self.look_of(p) for p in solid)
        w = np.array([power(p.area, .5) * (3 if p.piece.props else 1) / names[self.look_of(p)] for p in solid])
        order = self.rng.choice(len(solid), min(len(solid), 36), replace=False, p=w / w.sum())
        order = sorted(order[:12], key=lambda i: -solid[i].area) + list(order[12:])     # the large ones find room first
        used, kinds = sum(p.area for p, *_ in c.placed), Counter()
        target = cover * SZ.N * SZ.N
        for i in list(order) * math.ceil(SZ.K):        # a bigger map: the same pieces again, elsewhere
            p = solid[i]
            if used >= target or len(c.placed) > 60 * SZ.K or len(kinds) >= most:
                break
            look = self.look_of(p)
            if kinds[look] >= round(2 * SZ.K):
                continue
            times = 1 + int(p.area < 40) + int(p.area < 20)
            for _ in range(times):
                op = ALL[self.rng.integers(8)] if not p.piece.props else ALL[self.rng.integers(4)]
                if self._somewhere(p, op, 2 if p.top >= DEEP or p.area > 24 else 1):
                    kinds[look] += 1
                    used += p.area * self.folds

    @staticmethod
    def look_of(p):
        return p.area, tuple(sorted(Counter(v for row in p.look for v in row).items()))[:3]

    def _somewhere(self, p, op, gap, tries=60, near=None):
        h, w = turned(p.piece.tiles, op).shape
        for _ in range(tries):
            if near:
                x, z = near[self.rng.integers(len(near))]
                r, q = int(z + self.rng.normal(0, 3) - h / 2), int(x + self.rng.normal(0, 3) - w / 2)
            else:
                r, q = int(self.rng.integers(0, SZ.N + 1 - h)), int(self.rng.integers(0, SZ.N + 1 - w))
            if self.place(p, r, q, op, gap):
                return True
        return False

    def flowers(self, share):
        """the pictures on the plain ground: tufts, paths, tiles; most of them beside something"""
        c = self.canvas
        flat = [p for p in self.kit.pieces if self.usable(p) and p.flat and not p.piece.props and p.area <= 40
                and self._drawn_on_ground(p)]
        if not flat:
            return
        sites = [(q + p.size[1] / 2, r + p.size[0] / 2) for p, r, q, _ in c.placed if not p.flat] or c.pads
        w = np.array([power(p.area, .7) for p in flat])
        picks = self.rng.choice(len(flat), min(4, len(flat)), replace=False, p=w / w.sum())   # few kinds in one level
        used = 0
        for _ in range(round(60 * SZ.K)):
            if used >= share * SZ.N * SZ.N:
                break
            p = flat[picks[self.rng.integers(len(picks))]]
            spot = [sites[self.rng.integers(len(sites))]]           # a bed of them, side by side
            for _ in range(int(self.rng.integers(2, 7)) if p.area < 8 else 1):
                if self._somewhere(p, ALL[self.rng.integers(8)], 0, 8, spot):
                    used += p.area * self.folds
                    _, r, q, _ = c.placed[-self.folds]
                    spot = [(q + p.size[1] / 2, r + p.size[0] / 2)]

    def _drawn_on_ground(self, p):
        """a tuft or a path lets the ground be seen; a small picture that hides it belongs to a larger thing"""
        k = self.kit
        if all(k.contrast[v] <= 9 for v in p.used):              # a plain patch of shade
            return False
        ground = k.ground.colour[k.fill[p.ground][0]]
        return p.area >= 12 or all(abs(k.ground.colour[v] - ground).max() < 45 for v in p.used)

    # ------------------------------------------------- what the plan puts --
    def put_pieces(self):
        """the pieces the plan names, each as near as it fits to where the plan wants its middle"""
        for t in self.plan.get("pieces", []):
            if not 0 <= t["piece"] < len(self.kit.pieces):
                self.notes.append(f"there is no piece {t['piece']} in this world")
                continue
            p, op = self.kit.pieces[t["piece"]], (t.get("turn", 0), False)
            h, w = turned(p.piece.tiles, op).shape
            r, q = round(t["at"][1] - h / 2), round(t["at"][0] - w / 2)
            around = sorted((a * a + b * b, a, b) for a in range(-4, 5) for b in range(-4, 5))
            if not any(self.place(p, r + a, q + b, op, 1) for _, a, b in around):
                self.notes.append(f"no room for piece {t['piece']} ({w} x {h} tiles) near {t['at']}")

    def put_objects(self):
        known = {m.lower(): (m, rest) for (m, *rest), _ in reversed(self.models(""))}
        for t in self.plan.get("objects", []):
            got = known.get(t["object"].lower())
            if not got:
                self.notes.append(f"there is no object {t['object']} in this world")
                continue
            model, (profile, low, r2) = got
            x, z = (min(math.floor(v), SZ.N - 1) + .5 for v in t["at"])
            if not self.level_tile(x, z) or self.canvas.use[int(z), int(x)] not in (FREE, KEPT) or self.wet(int(self.canvas.at[int(z), int(x)])):
                self.notes.append(f"no level, dry, free ground for {t['object']} at {t['at']}")
                continue
            for k, p in enumerate(self.orbit(x, z)):
                self.canvas.prop(model, *p, profile, (t.get("turn", 0) + k * 4 // self.folds) * 1024, low, r2)
                self.canvas.use[min(int(p[1]), SZ.N - 1), min(int(p[0]), SZ.N - 1)] = KEPT

    # -------------------------------------------------------------- props --
    def scatter(self, count):
        """trees and rocks where the game puts them: a few kinds, singly and in small groups, off the ways"""
        c = self.canvas
        for words, share in ((TREES, .75), (ROCKS, .25)):
            kinds = self.models(*words)
            if not kinds:
                continue
            w = np.array([n for _, n in kinds], float)
            n, tries = 0, 0
            while n < count * SZ.K * share and tries < 300 * SZ.K:      # count: on a map of the game's size
                tries += 1
                x, z = self.rng.uniform(1.5, SZ.N - 1.5, 2)
                for _ in range(self.rng.integers(1, 4)):
                    x2, z2 = math.floor(x + self.rng.normal(0, 2)) + .5, math.floor(z + self.rng.normal(0, 2)) + .5
                    if not self.level_tile(x2, z2) or c.use[int(z2), int(x2)] != FREE or self.wet(int(c.at[int(z2), int(x2)])):
                        continue
                    (model, profile, low, r2), _ = kinds[self.rng.choice(len(kinds), p=w / w.sum())]
                    turn = int(self.rng.integers(0, 4)) * 1024
                    for k, p in enumerate(self.orbit(x2, z2)):
                        c.prop(model, *p, profile, turn + k * 4 // self.folds * 1024, low, r2)
                        c.use[min(int(p[1]), SZ.N - 1), min(int(p[0]), SZ.N - 1)] = KEPT
                        n += 1

    # ------------------------------------------------------------ the rest --
    def posts(self):
        """where the computer's buddies wait: at home by their pad and house, forward by the crates and between"""
        c = self.canvas
        for x, z in c.pads:
            back = atan2(z - SZ.M, x - SZ.M)
            for a in (-.9, .9):
                c.homes.append(self._stand(x + 4 * cos(back + a), z + 4 * sin(back + a)))
            for t, a in ((.35, .35), (.35, -.35)):
                d = hypot(x - SZ.M, z - SZ.M)
                c.posts.append(self._stand(x - d * t * cos(back + a), z - d * t * sin(back + a)))
        for zone in c.zones[:4]:
            z, x = np.mean(zone, 0) / 2 + .25
            c.posts.append(self._stand(x + 2.5, z))
        c.centre = self._stand(SZ.M, SZ.M, 2)
        c.finale = [self._stand(SZ.M + 6 * cos(a), SZ.M + 6 * sin(a), 2) for a in (.4, 2, 3.5, 5.1)]

    def _stand(self, x, z, room=1):
        steep = self.canvas.blocked()
        bad = grow(steep, room - 1) if room > 1 else steep
        r, q = np.nonzero(~bad & self.reach)
        if not len(r):
            raise Failed("nowhere to stand")
        r, q = r + .5, q + .5
        best = np.lexsort((r, q, (q - x) ** 2 + (r - z) ** 2))[0]
        return float(q[best]), float(r[best])

    def run(self):
        plan, c = self.plan, self.canvas
        if plan.get("rim"):
            r = plan["rim"]
            gaps = [q for x, z, n in r.get("gaps", []) for q in [(*p, n) for p in self.orbit(x, z)]]
            half = self.alike(shapes.rim(r.get("depth", 4), self.rng, gaps))
            if r.get("steps") or not self.bands("hill", self.main[0]):   # the hills stand on a step of their own
                wide = shapes.rim(r.get("depth", 4) + 3.5, self.rng, gaps)
                self.draw("plateau", self.alike(wide) | grow(half, 2))
            self.draw("hill", half)
        for s in plan.get("regions", []):
            if not self.region(s).any():
                self.notes.append(f"left out: {s['kind']} at {s.get('at') or s.get('points')}: it has no room or this ground has no such edge")
        if plan.get("landmark", True) and self.folds > 1:
            self.landmark = self.middle()
        self.put_pieces()
        cover = plan.get("furniture", .2)
        if SZ.N == 64:
            self.furnish(cover * .5, 50, 4)
        self.bases()
        if self.goal == "domination":
            objectives.place_points(self)
        if self.goal != "bombball":                    # no crates fall in the game's own Bomb Ball maps
            self.crates()
        extras.put(self)
        if SZ.N != 64:      # a bigger map has many more pieces: what the plan places finds its room before them
            self.furnish(cover * .5, 50, 4)
        self.put_objects()
        self.furnish(cover)
        self.flowers(plan.get("flowers", .06))
        self.scatter(plan.get("props", 24))
        self.reach = self.reached()
        self.posts()
        if self.goal == "capture":
            c.route = objectives.route(self)
        return c

    def reached(self):
        lab, _ = label(~self.canvas.blocked())
        x, z = self.canvas.pads[0]
        return lab == lab[int(z), int(x)] if lab[int(z), int(x)] else np.zeros((SZ.N, SZ.N), bool)


def build(kit, plan):
    b = Builder(kit, plan)
    b.run()
    return b
