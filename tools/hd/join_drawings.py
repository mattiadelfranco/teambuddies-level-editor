#!/usr/bin/env python3
"""Makes one file of the game's own drawings: hd/hd_arms.dat and after it hd/shapes_*.dat, one for each group of models, which the
game reads one by one.
  join_drawings.py <the game's hd folder> <the file to write>"""
import glob, os, struct, sys

folder, out = sys.argv[1:]
files = [os.path.join(folder, "hd_arms.dat"), *sorted(glob.glob(os.path.join(folder, "shapes_*.dat")))]
count, drawings = 0, b""
for name in files:
    data = open(name, "rb").read()
    magic, n = struct.unpack_from("<4sI", data)
    assert magic == b"TBHA", name + " is not a file of drawings"
    count, drawings = count + n, drawings + data[8:]
with open(out, "wb") as f:
    f.write(struct.pack("<4sI", b"TBHA", count) + drawings)
print("%s: %d drawings from %d files, %d bytes" % (out, count, len(files), len(drawings) + 8))
