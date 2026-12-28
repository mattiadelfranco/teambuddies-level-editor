#!/usr/bin/env python3
"""Makes one of a level's own HD models (the hd/ folder of a .tbmap, docs/TBMAP_FORMAT.md) from a 3D model.

  hd_scene_model.py MODEL.glb NAME.tbht (--height SQUARES | --scale SQUARES) [--no-outline]
  hd_scene_model.py MODEL.obj PICTURE.png NAME.tbht (--height SQUARES | --scale SQUARES) [--no-outline]

--height: how high it is, in squares of the ground (a Buddy is a little under one). --scale: how many squares one of the model's own
units is, where several models are to keep their sizes to each other. Its lowest point stands on the ground, the middle of its
box at the place the level gives it; what looks at whoever made it (+z, Blender's -y) looks where the second number of its place grows.
hd_model_files.py says what of a model is read. Its normals say how the light falls; without them faces that meet at less than
40 degrees are smooth.
"""
import os, sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import hd_model_files
import hd_textured_obj

SQUARE = 512                # the game's units along a square of the ground
MAX_BYTES = 8 << 20         # shared/tbmap.h: MAX_HD_BYTES
MOST_TRIANGLES = 100000
MOST_SIDE = 2048            # pixels of its picture, game/hd/models/hd_textured.cpp


def on_the_ground(triangles, height=None, scale=None):
    """The triangles in the game's axes and units: down is more, further is more. One of height and scale is given."""
    places = [corner[0] for t in triangles for corner in t]
    lowest = [min(p[k] for p in places) for k in range(3)]
    highest = [max(p[k] for p in places) for k in range(3)]
    if scale is None:
        if highest[1] <= lowest[1]:
            raise ValueError("the model is flat: give --scale")
        scale = height / (highest[1] - lowest[1])
    from_ = ((lowest[0] + highest[0]) / 2, lowest[1], (lowest[2] + highest[2]) / 2)
    signs = (1, -1, -1)     # half a turn: what goes around one way still does
    place = lambda p: tuple(signs[k] * (p[k] - from_[k]) * scale * SQUARE for k in range(3))
    normal = lambda n: tuple(signs[k] * n[k] for k in range(3))
    return [tuple((place(p), texture, normal(n)) for p, texture, n in t) for t in triangles]


def picture_of(png):
    """The PNG as the game takes it, without what is not the picture."""
    width, height, depth, _, _, _, interlaced = hd_model_files.png_head(png)
    if depth > 8 or interlaced or not 0 < width <= MOST_SIDE or not 0 < height <= MOST_SIDE:
        raise ValueError("the picture must be a PNG of 8 bits a channel, not interlaced, %d pixels a side at most" % MOST_SIDE)
    return hd_textured_obj.picture_only(png)


def main(argv):
    names, sizes, outline = [], {"--height": None, "--scale": None}, True
    words = iter(argv[1:])
    for word in words:
        if word == "--no-outline":
            outline = False
        elif word in sizes:
            sizes[word] = float(next(words, ""))
        else:
            names.append(word)
    height, scale = sizes["--height"], sizes["--scale"]
    if len(names) not in (2, 3) or (height is None) == (scale is None):
        print(__doc__)
        return 2
    if not (height or scale) > 0:
        raise ValueError("the size must be more than 0")
    triangles, png = hd_model_files.read_model(names[0], names[1] if len(names) == 3 else None)
    if len(triangles) > MOST_TRIANGLES:
        raise ValueError("the model has %d triangles, more than the %d a level's may have" % (len(triangles), MOST_TRIANGLES))
    laid = on_the_ground(hd_textured_obj.with_normals(triangles), height, scale)
    made = hd_textured_obj.record(laid, picture_of(png), outline)
    if len(made) > MAX_BYTES:
        raise ValueError("the model is %d bytes, more than the %d a level takes" % (len(made), MAX_BYTES))
    with open(names[-1], "wb") as f:
        f.write(made)
    print("wrote %s (%d triangles, %d bytes)" % (names[-1], len(triangles), len(made)))
    return 0


if __name__ == "__main__":
    try:
        sys.exit(main(sys.argv))
    except (ValueError, KeyError, IndexError, OSError) as e:
        print("error:", e)
        sys.exit(1)
