"""Pictures for whoever designs a level without having played it, an AI first of all: a level from above with its
coordinates, a map of its heights beside it, and the sheet of a world's pieces with their numbers."""
from collections import Counter

import numpy as np
from PIL import Image, ImageDraw

from .canvas import Canvas, shut
from .level import draw
from .pieces import grounds
from .save import TEAMS, preview

EDGE = 26                                  # the margin the coordinates are written in
WATER = {3: (70, 130, 230), 5: (110, 80, 40), 4: (240, 90, 20), 7: (120, 200, 40), 1: (190, 230, 255)}


def ruled(im, scale):
    """the picture with x along its top and z down its side, every 8 tiles, and a thin line there"""
    out = Image.new("RGB", (im.width + EDGE, im.height + EDGE), (24, 24, 28))
    out.paste(im, (EDGE, EDGE))
    pen = ImageDraw.Draw(out, "RGBA")
    for t in range(0, round(im.width / scale) + 1, 8):
        at = EDGE + min(t * scale, im.width - 1)
        pen.line([at, EDGE, at, out.height], fill=(255, 255, 255, 60))
        pen.line([EDGE, at, out.width, at], fill=(255, 255, 255, 60))
        pen.text((min(at - 5, out.width - 14), 8), str(t), fill=(255, 255, 255))
        pen.text((6, min(at - 5, out.height - 12)), str(t), fill=(255, 255, 255))
    return out


def heights(height, surface, pads, zones, scale):
    """where one can walk: the brighter the higher, dark red what nobody walks up, water and lava in their colours"""
    side = height.shape[0] - 1
    h = height[:side, :side] - np.median(height)
    v = np.clip(120 + h * 2.2, 40, 235)
    rgb = np.stack([v, v, v * .85], -1).astype(np.uint8)
    s = surface[::2, ::2] & 15
    for k, colour in WATER.items():
        rgb[s == k] = colour
    rgb[shut(height, surface)[::2, ::2]] = (90, 25, 25)
    im = Image.fromarray(rgb).resize((side * scale, side * scale), Image.NEAREST)
    pen = ImageDraw.Draw(im)
    for zone in zones:
        z, x = np.min(zone, 0) * scale / 2
        z2, x2 = (np.max(zone, 0) + 1) * scale / 2
        pen.rectangle([x, z, x2, z2], outline=(255, 0, 255), width=2)
    for i, (x, z) in enumerate(pads):
        pen.rectangle([(x - 1) * scale, (z - 1) * scale, (x + 1) * scale, (z + 1) * scale], fill=TEAMS[i % len(TEAMS)], outline=(255, 255, 255))
    return im


def both(im, plan):
    out = Image.new("RGB", (im.width + plan.width + 8, max(im.height, plan.height)), (24, 24, 28))
    out.paste(im, (0, 0))
    out.paste(plan, (im.width + 8, 0))
    return out


def of_canvas(canvas, kit, scale=13):
    side = canvas.height.shape[0] - 1                   # a bigger map: fewer dots a tile, but a larger picture
    scale, small = (scale, 7) if side == 64 else (max(8, scale * 64 // side), max(4, 7 * 64 // side))
    return both(ruled(preview(canvas, kit, 16).resize((side * scale,) * 2, Image.LANCZOS), scale),
                ruled(heights(canvas.height, canvas.surface, canvas.pads, canvas.zones, small), small))


def of_level(level, scale=9):
    """one of the game's own levels, the same way"""
    im = Image.fromarray(draw(level.tiles, level.cluts, level.px, level.height, 16)).resize((64 * scale,) * 2, Image.LANCZOS)
    pen = ImageDraw.Draw(im)
    for i, (x, z) in enumerate(level.pads):
        pen.rectangle([(x - 1) * scale, (z - 1) * scale, (x + 1) * scale, (z + 1) * scale], fill=TEAMS[i % len(TEAMS)], outline=(255, 255, 255))
    for p in level.props:
        pen.ellipse([p.x * scale - 2, p.z * scale - 2, p.x * scale + 2, p.z * scale + 2], fill=(0, 255, 255), outline=(0, 0, 0))
    return both(ruled(im, scale), ruled(heights(level.height, level.surface, level.pads, level.zones, 5), 5))


def useful(kit, usable, most=60):
    """the numbers of the pieces worth naming in a plan: one of each look, on the widest grounds, the large ones first"""
    wide = [g[0] for g in grounds(kit.ground)][:2]
    seen, out = set(), []
    order = sorted(range(len(kit.pieces)), key=lambda i: -kit.pieces[i].area)
    for i in order:
        p = kit.pieces[i]
        key = p.area, tuple(sorted(Counter(v for row in p.look for v in row).items()))[:4]
        if key in seen or not usable(p) or p.ground not in wide or p.area < 4 or (p.flat and p.area < 9 and not p.piece.props):
            continue
        seen.add(key)
        out.append(i)
    return sorted(out[:most])


def sheet(kit, numbers, scale=12):
    """[(number, picture box)] drawn on one picture: each piece on its own ground, with its number"""
    todo = sorted(numbers, key=lambda i: -kit.pieces[i].size[0])
    pages, page, spots = [], None, []
    x = z = tall = 0
    for i in todo:
        p = kit.pieces[i]
        h, w = p.size
        if page is not None and x + w + 2 > 63:
            x, z, tall = 0, z + tall + 2, 0
        if page is None or z + h + 3 > 64:
            page = Canvas(kit, kit.pieces[todo[0]].ground, 0, np.random.default_rng(0))
            pages.append((page, []))
            x = z = tall = 0
        box = slice(z, z + h + 3), slice(x, x + w + 3)
        page.at[box] = p.ground
        look, turn = kit.fill[p.ground]
        page.look[z:z + h + 2, x:x + w + 2], page.turn[z:z + h + 2, x:x + w + 2] = look, turn
        page.put(p, z + 1, x + 1, (0, False))
        pages[-1][1].append((i, x + 1, z + 1))
        x, tall = x + w + 2, max(tall, h)
    out = []
    for page, spots in pages[:2]:
        im = preview(page, kit, 16).resize((64 * scale,) * 2, Image.LANCZOS)
        pen = ImageDraw.Draw(im)
        for i, x, z in spots:
            at = x * scale - 8, z * scale - 10
            pen.rectangle([at[0] - 2, at[1], at[0] + 7 * len(str(i)) + 1, at[1] + 11], fill=(0, 0, 0))
            pen.text(at, str(i), fill=(255, 255, 0))
        bottom = max(z + kit.pieces[i].size[0] for i, x, z in spots)
        out.append((im.crop((0, 0, im.width, min(im.height, (bottom + 2) * scale))), [i for i, *_ in spots]))
    return out
