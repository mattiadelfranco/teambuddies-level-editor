"""tb_pictures.py - the ground pictures a map's maker brings: an image of theirs, painted on the map like any tile.

One lies in the level's edit three times (the port's docs/TBMAP_FORMAT.md, "textures/" and "ground_pictures"):
- a cell of 64 x 64 dots in the level's .TIM with sixteen colours of its own, so that a square can show it as any other tile. The
  game's atlases are full: these cells lie in columns added at their right, and none of the game's tiles is lost;
- textures/<hash>.png, the image as large as it came: the game draws it in place of that cell, which it knows by the hash;
- a line of the manifest: its name, what the ground does where it is painted, and how it meets the ground beside.

A cell is seen upside down, and the image lies in both files as the cell does. The cell's last row is no part of the image:
it holds a number made from it in two colours that look the same, so two images never have the same hash and a plain one is
never taken for a tile of the game's. The same row tells these cells from all others (is_own()).
"""
import hashlib
import io
import json
import os
import re
import struct
import warnings

import tb_padart

FOLDER, KEY = "textures", "ground_pictures"
NAME = r"[0-9a-f]{16}"
GROUNDS = ("plain", "lava", "poison", "water", "ice", "snow", "mud")      # web/js/surface.js has what each does
EDGES = ("soft", "straight")
MOST_NAME = 40
SIDE, SMALLEST = 512, 64            # of the image that is kept: larger ones are made smaller, smaller ones larger
MAX_UPLOAD = 16 << 20
MAX_SIDE, MAX_PIXELS = 2048, 16 << 20      # what the port takes: each picture's sides, and all of a level's together
CELL, PAD = 64, 6                   # dots a side, and how many of its edge the port's hash repeats around it
COLOURS, TWINS = 14, (14, 15)       # the image's colours, and the two the last row is written in
MOST_ROWS = 250                     # rows of colours in a .TIM (tb_level.import_cell)
MOST_COLUMNS = 40                   # of cells in one: farther right the port keeps the pictures of things (picture_places.cpp)
IMPORTS = "atlas_imports.json"      # which colours the tiles from other maps came with, by their cells' numbers (tb_level.py)


# ---------------------------------------------------------------- the port's hash of a cell (game/renderer/texpack.cpp)
def rgba_of(colour):
    """a colour of a .TIM as the port hashes it"""
    if not colour:
        return 0
    red, green, blue = (((colour >> shift & 31) * 255 + 15) // 31 for shift in (0, 5, 10))
    return red | green << 8 | blue << 16 | 0xFF000000


def hash_of(dots, colours):
    """what the port names a picture in place of this cell: dots, 64 rows of 64 colour numbers; colours, 16 as in the .TIM"""
    rgba, side = [rgba_of(c) for c in colours], CELL + 2 * PAD
    inner = [min(max(i - PAD, 0), CELL - 1) for i in range(side)]
    x = 0x9E3779B97F4A7C15 ^ (side << 32 | side)
    for row in inner:
        for column in inner:
            x = (x ^ rgba[dots[row][column]]) * 0x100000001B3 & 0xFFFFFFFFFFFFFFFF
            x ^= x >> 29
    return f"{x or 1:016x}"


# ---------------------------------------------------------------- an image, as the level has it
def opened(data):
    """the image of a PNG the page sent, whole and without anything else the file holds"""
    from PIL import Image
    if len(data) > MAX_UPLOAD:
        raise ValueError(f"the picture is bigger than {MAX_UPLOAD >> 20} MB")
    if data[:8] != b"\x89PNG\r\n\x1a\n" or len(data) < 33:
        raise ValueError("the picture is not a PNG")
    width, height = struct.unpack_from(">II", data, 16)      # before anything is unpacked
    if not (0 < width <= MAX_SIDE and 0 < height <= MAX_SIDE):
        raise ValueError(f"the picture is {width} x {height}: at most {MAX_SIDE} on each side")
    try:
        with warnings.catch_warnings():
            warnings.simplefilter("error")
            image = Image.open(io.BytesIO(data), formats=["PNG"]).convert("RGBA")
    except Exception:
        raise ValueError("the picture is damaged, or not one this can read")
    return image


def square_of(image):
    """its middle, as wide as high, of a size the level keeps; where it is see-through, its own middle colour"""
    from PIL import Image
    side = min(image.size)
    left, top = (image.width - side) // 2, (image.height - side) // 2
    image = image.crop((left, top, left + side, top + side))
    if side > SIDE:
        image = image.resize((SIDE, SIDE), Image.LANCZOS)
    elif side < SMALLEST:                            # small ones are drawn dot by dot: they stay so
        larger = -(-SMALLEST // side) * side
        image = image.resize((larger, larger), Image.NEAREST)
    if image.getextrema()[3][0] < 255:
        red, green, blue, alpha = image.resize((1, 1), Image.BOX).getpixel((0, 0))      # Pillow counts each dot by its alpha
        behind = Image.new("RGBA", image.size, (red, green, blue, 255) if alpha else (128, 128, 128, 255))
        image = Image.alpha_composite(behind, image)
    return image.convert("RGB")


def cell_of(image):
    """(64 rows of 64 colour numbers, 16 colours) of the cell that stands for an image which lies as cells do"""
    from PIL import Image
    small = image.resize((CELL, CELL), Image.LANCZOS)
    few = small.quantize(COLOURS, method=Image.Quantize.MEDIANCUT, kmeans=2, dither=Image.Dither.NONE)
    palette, numbers = few.getpalette()[:COLOURS * 3], few.tobytes()
    five = [[v >> 3 for v in palette[i:i + 3]] for i in range(0, len(palette), 3)]
    word = lambda c: max(c[0] | c[1] << 5 | c[2] << 10, 0x0421)      # 0 is no colour at all in a .TIM: black is the nearest to it
    colours = [word(c) for c in five] + [0x0421] * (COLOURS - len(five))
    last = small.crop((0, CELL - 1, CELL, CELL)).resize((1, 1), Image.BOX).getpixel((0, 0))
    twin = [v >> 3 for v in last]
    twin[2] = min(twin[2] | 1, 31)                   # the two differ in the last bit of blue, and neither is 0
    if twin == [0, 0, 1]:
        twin[0] = 1
    first = twin[0] | twin[1] << 5 | twin[2] << 10
    dots = [list(numbers[y * CELL:(y + 1) * CELL]) for y in range(CELL)]
    number = int.from_bytes(hashlib.sha256(struct.pack("<2I", *image.size) + image.tobytes()).digest()[:8], "big")
    dots[-1] = [TWINS[number >> x & 1] for x in range(CELL)]
    return dots, colours + [first, first - 0x0400]


def png_of(image):
    out = io.BytesIO()
    image.save(out, "PNG", optimize=True)
    return out.getvalue()


# ---------------------------------------------------------------- the level's .TIM
def _lines(tim, cell):
    """the dots of a cell, a row at a time"""
    return [[v for b in tim[at:at + CELL // 2] for v in (b & 15, b >> 4)] for at in tb_padart._cell(tim, cell)]


def is_own(tim, cell):
    """whether a cell of an atlas is one made here"""
    rows = [bytes(tim[at:at + CELL // 2]) for at in tb_padart._cell(tim, cell)]
    twins = {a | b << 4 for a in TWINS for b in TWINS}
    return twins >= set(rows[-1]) and not any(v & 15 in TWINS or v >> 4 in TWINS for row in rows[:-1] for v in row)


def _colours(tim, row):
    return struct.unpack_from("<16H", tim, 20 + row * 32)


def places(tim):
    """{hash: (cell, row of colours)} of the pictures made here that an atlas has"""
    rows, _, _, columns, lines = tb_padart._tim(tim)
    alike = [r for r in range(rows) if _colours(tim, r)[TWINS[0]] - _colours(tim, r)[TWINS[1]] == 0x0400]
    cells = [c for c in range(columns * lines) if is_own(tim, c)]
    if not alike or not cells:
        return {}
    import numpy
    side = CELL + 2 * PAD
    inner = numpy.clip(numpy.arange(side) - PAD, 0, CELL - 1)
    dots = numpy.array([_lines(tim, c) for c in cells], dtype=numpy.uint8)[:, inner][:, :, inner].reshape(len(cells), -1)
    rgba = numpy.array([[rgba_of(c) for c in _colours(tim, r)] for r in alike], dtype=numpy.uint64)
    x = numpy.full((len(cells), len(alike)), 0x9E3779B97F4A7C15 ^ (side << 32 | side), dtype=numpy.uint64)
    times, shift = numpy.uint64(0x100000001B3), numpy.uint64(29)
    for at in range(side * side):                    # hash_of() of every cell in every such row at once
        x = (x ^ rgba[:, dots[:, at]].T) * times
        x ^= x >> shift
    return {f"{int(v) or 1:016x}": (cells[c], alike[r]) for (c, r), v in numpy.ndenumerate(x)}


def _is_empty(tim, cell):
    return not any(any(tim[at:at + CELL // 2]) for at in tb_padart._cell(tim, cell))


def _free_place(tim, pnd, first):
    """an empty cell nothing uses in the columns after the first `first`, the game's own; None: there is none"""
    columns = tb_padart._tim(tim)[3]
    return next((c for c in sorted(tb_padart._free_cells(tim, pnd)) if c % columns >= first and _is_empty(tim, c)), None)


def _widen(tim):
    """one more column of empty cells at the right. A cell's number changes with it (row * columns + column), its place does not"""
    _, stride, dots, columns, _ = tb_padart._tim(tim)
    if columns >= MOST_COLUMNS:
        raise ValueError("this map has no room for another texture: remove one first")
    more = CELL // 2
    rows = [tim[at:at + stride] + bytes(more) for at in range(dots, len(tim) - stride + 1, stride)]
    head = dots - 12
    _, _, _, _, high = struct.unpack_from("<I4H", tim, head)
    struct.pack_into("<I", tim, head, 12 + (stride + more) * high)
    struct.pack_into("<H", tim, head + 8, (stride + more) // 2)
    tim[dots:] = b"".join(rows[:high])


def _write_cell(tim, cell, dots):
    for at, row in zip(tb_padart._cell(tim, cell), dots):
        tim[at:at + CELL // 2] = bytes(row[i] | row[i + 1] << 4 for i in range(0, CELL, 2))


def _write_colours(tim, row, colours):
    """row: None, a new one at the end"""
    rows = tb_padart._tim(tim)[0]
    packed = struct.pack("<16H", *colours)
    if row is not None:
        tim[20 + row * 32:20 + (row + 1) * 32] = packed
        return
    if rows >= MOST_ROWS:
        raise ValueError(f"this map has {MOST_ROWS} sets of colours, all a map can have")
    tim[20 + rows * 32:20 + rows * 32] = packed
    struct.pack_into("<I", tim, 8, struct.unpack_from("<I", tim, 8)[0] + 32)
    struct.pack_into("<H", tim, 18, rows + 1)


def _unused_row(tim, pnd, first):
    """a row of colours added after the game's own (the first `first`) that nothing on the map uses any more; else None"""
    with tb_padart.sized(tb_padart.side_of(pnd)):
        at, squares = tb_padart.tiles_offset(pnd), tb_padart.SIDE ** 2
        frames = tb_padart._anim(at)
    used = {pnd[at + i * tb_padart.REC + 7] for i in range(squares)}
    many = max(struct.unpack_from("<h", pnd, frames)[0], 0)
    used |= {v for i in range(many) for v in pnd[frames + 2 + i * 12:frames + 14 + i * 12]}      # wherever a frame keeps it
    used |= {row for _, row in places(tim).values()}
    return next((r for r in range(first, tb_padart._tim(tim)[0]) if r not in used), None)


# ---------------------------------------------------------------- the edit's folder
def _read(path):
    with open(path, "rb") as f:
        return f.read()


def _replace(path, data):
    """the whole file at once: a picture is in all three places or in none"""
    with open(path + ".new", "wb") as f:
        f.write(data)
    os.replace(path + ".new", path)


def _manifest(folder):
    try:
        with open(os.path.join(folder, "tbmap.json"), encoding="utf-8") as f:
            manifest = json.load(f)
    except (OSError, ValueError, RecursionError):
        return {}
    return manifest if isinstance(manifest, dict) else {}


def _tidy_name(name):
    name = "".join(c if c.isprintable() else " " for c in str(name)).strip()[:MOST_NAME].strip()
    return name or "My texture"


def about(entry):
    """a line of the manifest as this reads it, whoever wrote it"""
    entry = entry if isinstance(entry, dict) else {}
    ground, edges = entry.get("ground"), entry.get("edges")
    return {"name": _tidy_name(entry.get("name", "")), "ground": ground if ground in GROUNDS else "plain",
            "edges": edges if edges in EDGES else "straight"}


def _path(folder, name):
    if not re.fullmatch(NAME, str(name)):
        raise ValueError("not a picture's name")
    return os.path.join(folder, FOLDER, name + ".png")


def of_manifest(folder, manifest=None):
    """{hash: its line} of the manifest's pictures that have their image; what a package takes with it"""
    lines = (_manifest(folder) if manifest is None else manifest).get(KEY)
    return {name: about(line) for name, line in lines.items()
            if re.fullmatch(NAME, name) and os.path.exists(_path(folder, name))} if isinstance(lines, dict) else {}


def of_level(folder):
    """what the page is given: [{"id", "name", "ground", "edges", "cell", "colours"}], in the order they came"""
    lines = of_manifest(folder)
    path = tb_padart._one(folder, ".TIM")
    where = places(_read(path)) if lines and path else {}
    return [{"id": name, **line, "cell": where[name][0], "colours": where[name][1]} for name, line in lines.items() if name in where]


def image(folder, name):
    """the bytes of a picture's PNG"""
    return _read(_path(folder, name))


def _save_lines(folder, lines):
    manifest = _manifest(folder)
    if lines:
        manifest[KEY] = lines
    else:
        manifest.pop(KEY, None)
    _replace(os.path.join(folder, "tbmap.json"), json.dumps(manifest, indent=2, ensure_ascii=False).encode("utf-8"))


def _pixels(folder, but=None):
    """of all the pictures the port reads with the level"""
    pictures = os.path.join(folder, FOLDER)
    paths = [os.path.join(pictures, f) for f in (os.listdir(pictures) if os.path.isdir(pictures) else [])
             if re.fullmatch(NAME + r"\.png", f) and f != f"{but}.png"]
    paths.append(os.path.join(folder, "loading.png"))
    total = 0
    for path in paths:
        if os.path.exists(path):
            with open(path, "rb") as f:
                head = f.read(24)
            if len(head) == 24:
                width, height = struct.unpack_from(">II", head, 16)
                total += width * height
    return total


def _renumber_imports(folder, was, now):
    """the tiles from other maps after the atlas went from `was` columns to `now`"""
    path = os.path.join(folder, IMPORTS)
    if was != now and os.path.exists(path):
        kept = {int(cell): row for cell, row in json.loads(_read(path)).items()}
        _replace(path, json.dumps({str(cell // was * now + cell % was): row for cell, row in kept.items()}).encode())


def add(folder, bind, entry, png, line, instead_of=None):
    """A picture on the level, in a place of its own or in that of another one of its maker's (instead_of: its hash; the
    squares that show it show the new one). Answers its hash"""
    from PIL import Image
    lines, kept = of_manifest(folder), square_of(opened(png))
    lying = kept.transpose(Image.Transpose.FLIP_TOP_BOTTOM)
    dots, colours = cell_of(lying)
    name, data = hash_of(dots, colours), png_of(lying)
    if name in lines and name != instead_of:
        raise ValueError(f"this image is already on the map, as “{lines[name]['name']}”")
    if _pixels(folder, instead_of) + kept.width * kept.height > MAX_PIXELS:
        raise ValueError("this map has no room for another texture: remove one first")

    path, pnd = tb_padart._one(folder, ".TIM"), _read(tb_padart._one(folder, ".PND"))
    tim = bytearray(_read(path))
    columns, where = tb_padart._tim(tim)[3], places(tim)
    if instead_of is not None:
        if instead_of not in lines or instead_of not in where:
            raise ValueError("that texture is no longer on the map")
        cell, row = where[instead_of]
    else:
        game = tb_padart._tim(tb_padart.atlas_of(tb_padart.home(bind, folder, entry)))
        cell, row = _free_place(tim, pnd, game[3]), _unused_row(tim, pnd, game[0])
        if cell is None:
            _widen(tim)
            cell = columns                           # the new column's first
    _write_cell(tim, cell, dots)
    _write_colours(tim, row, colours)

    os.makedirs(os.path.join(folder, FOLDER), exist_ok=True)
    _replace(_path(folder, name), data)
    _replace(path, bytes(tim))
    _renumber_imports(folder, columns, tb_padart._tim(tim)[3])
    line = about(line)
    _save_lines(folder, {name if n == instead_of else n: line if n == instead_of else l for n, l in lines.items()}
                if instead_of else {**lines, name: line})
    if instead_of and instead_of != name:
        os.remove(_path(folder, instead_of))
    return name


def change(folder, name, line):
    """its name, what its ground does, its edges"""
    lines = of_manifest(folder)
    if name not in lines:
        raise ValueError("that texture is no longer on the map")
    lines[name] = about({**lines[name], **line})
    _save_lines(folder, lines)
    return lines[name]


def remove(folder, name):
    """off the level: its cell is empty again. Not while a square of the saved level shows it"""
    lines = of_manifest(folder)
    if name not in lines:
        raise ValueError("that texture is no longer on the map")
    path = tb_padart._one(folder, ".TIM")
    tim = bytearray(_read(path))
    where = places(tim).get(name)
    if where:
        _write_cell(tim, where[0], [[0] * CELL] * CELL)
        if where[0] not in tb_padart._free_cells(tim, _read(tb_padart._one(folder, ".PND"))):
            raise ValueError("the saved map still shows this texture: save the level, then remove it")
        _replace(path, bytes(tim))
    del lines[name]
    _save_lines(folder, lines)
    os.remove(_path(folder, name))
