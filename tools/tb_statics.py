"""tb_statics.py - STATICS.BIN: what a level's objects do when hit, and what its extra list places.

One table, the same in every level, with two readers in the game (docs/FORMATS.md, "Static objects"):
- each object instance names a record: its life and what it leaves when it breaks. The model is the instance's own.
- the extra list names a record too, but there the game only takes the record's FIRST drop and uses that toy's index
  as a VEHICLE index: the list places vehicles, turrets among them, whatever the record's name says.
"""
import re
import struct

RECORD = 64
VEHICLE_ENTRY = 1120   # vehicle v's model: DAT entry 1120 + v
VEHICLES = 84
VEHICLE_CLASS = 1      # TOYS.BIN: 0 power-up, 1 vehicle, 2 weapon, 3 buddy


def parse_toys(d):
    """TOYS.BIN: [(class, index in its class)], by toy id"""
    n = struct.unpack_from("<I", d, 0)[0]
    return [struct.unpack_from("<2i", d, 4 + i * 12) for i in range(n)]


def readable(name):
    """a record's name: in the files made without a disc it is in capitals, with _ for all that is no letter"""
    if not name.isupper():
        return name
    for of, to in (("^TURRET(?=[A-Z])", "TURRET "), ("_AUTO_$", " (AUTO)"), ("_S_", "'S "), ("[_ ]+", " ")):
        name = re.sub(of, to, name)
    return " ".join(word.capitalize() for word in name.split(" ")).replace("(auto)", "(Auto)")


def parse_statics(d):
    """STATICS.BIN: [{name, hp, flags, chance (of 4096), drops [[toy, how many], ...]}], by record"""
    n = struct.unpack_from("<I", d, 4)[0]
    pairs = 12 + n * RECORD
    out = []
    for i in range(n):
        o = 12 + i * RECORD
        flags, hp, _, count, start, chance = struct.unpack_from("<6I", d, o + 32)
        out.append({"name": readable(d[o:o + 32].split(b"\0")[0].decode("latin-1").strip()), "hp": hp, "flags": flags,
                    "chance": chance,
                    "drops": [list(struct.unpack_from("<2I", d, pairs + (start + k) * 8)) for k in range(count)]})
    return out


def placed_vehicles(statics, toys):
    """{record: vehicle index the extra list places with it}. A record that drops nothing is left out: the game then
    reads memory nobody set, and what appears (if anything) changes from one run to the next."""
    out = {}
    for i, s in enumerate(statics):
        if s["drops"] and s["drops"][0][0] < len(toys):
            v = toys[s["drops"][0][0]][1]
            if 0 <= v < VEHICLES:
                out[i] = v
    return out


def vehicle_toys(toys):
    """{vehicle index: toy id}, for the vehicle's name"""
    out = {}
    for t, (cls, index) in enumerate(toys):
        if cls == VEHICLE_CLASS:
            out.setdefault(index, t)
    return out
