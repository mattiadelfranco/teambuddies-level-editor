"""tb_ours.py - where there is no disc: the files that the PC port makes of its own texts (--editor-data), in the folders and by the
names that tb_extract.py gives the disc's, so that every other tool reads them the same way.

  FILES/<idx>.bin    the archive's files as the port's battles have them, with the ground of the levels drawn (tb_drawn.py)
  TOYS/names.txt     the names of the toys, a line each
  BATTLES            the port's values/battles.txt: "map type/teams/rules ...", a line for each map
"""
import io, os, re, struct

from tb_extract import parse_bind_header, write_folder
from tb_paths import BATTLES, FILES, TOYS

COMMON, TYPES = 953, 955                    # the tables that all battles share, with the crate recipes; what things are
FIRST_BATTLE_SET = 41                       # the recipes before it are of the maps, one each
BATTLE_SETS = ("0_BT_PARK_AREA", "1_BT_PLAINS_AREA", "2_BT_DESERT_AREA", "3_BT_WOODS_AREA", "4_BT_ICE_AREA", "5_BT_ORIENTAL_AREA",
               "6_BT_JUNGLE_AREA", "7_BT_MOON_AREA", "10_BT_ALL_FLAME_WEAPONS", "11_BT_LIGHTNING_WEAPONS", "12_BT_ALL_GRENADES_1",
               "13_BT_ALL_GRENADES_2", "14_BT_ALL_HEAVY_WEAPONS_1", "15_BT_ALL_HEAVY_WEAPONS_2", "16_BT_ALL_ROCKET_WEAPONS",
               "17_BT_ALL_MISSILE_WEAPONS", "18_BT_ALL_SPECIAL_WEAPONS", "19_BT_FLYING_1", "20_BT_FLYING_2", "21_BT_FLYING_3",
               "22_BT_FLYING_4", "23_BT_STEALTH_1", "24_BT_STEALTH_2", "25_BT_SPACE", "26_BT_BIKES")
SHARED_TYPES = {"SHOTS.BIN": "PROJECTILES.BIN", "VEHICLES.BIN": "VEHICLES.BIN", "UNITS.BIN": "BUDDIES.BIN"}   # on the disc COMMON has them too
BATTLES_OF_MAPS = 3                         # the disc's list of them
NAMES_OF_TOYS = (15, 16, 17)                # in English, Italian and Spanish: here all in English


def disc_name(name):
    """of a part of COMMON"""
    of_map, of_set = re.fullmatch(r"MAP_(\d+)\.BIN", name), re.fullmatch(r"TOYS_BT_(\d+)\.BIN", name)
    if of_map:
        return f"{of_map[1]}_CRATECONTENTS.BIN"
    return BATTLE_SETS[int(of_set[1]) - FIRST_BATTLE_SET] + ".BIN" if of_set else name


def battles_of_maps(text):
    """the port's list as the disc's: how many maps; for each how many battles, and the word where they start; a word for each battle"""
    maps = [[tuple(map(int, battle.split("/"))) for battle in line.split()[1:]] for line in text.splitlines() if line[:1].isdigit()]
    heads, words = [struct.pack("<2H", 0, len(maps))], []
    for battles in maps:
        heads.append(struct.pack("<2H", len(battles), 1 + len(maps) + len(words)))
        words += [struct.pack("<4B", teams, kind, rules, 0) for kind, teams, rules in battles]
    return b"".join(heads + words)


def unpack(out):
    raw = os.path.join(out, "raw")
    os.makedirs(raw, exist_ok=True)

    def write(idx, blob):
        with open(os.path.join(raw, f"{idx:04d}.bin"), "wb") as f:
            f.write(blob)

    for name in sorted(os.listdir(FILES)):
        if not re.fullmatch(r"\d{4}\.bin", name):
            continue
        idx = int(name[:4])
        with open(os.path.join(FILES, name), "rb") as f:
            blob = f.read()
        write(idx, blob)
        parts = parse_bind_header(io.BytesIO(blob), 0)
        if not parts:
            continue
        if idx == COMMON:
            parts = [(disc_name(part), *where) for part, *where in parts]
        write_folder(out, idx, blob, parts)
        if idx == TYPES:
            write_folder(out, COMMON, blob, [(SHARED_TYPES[part], *where) for part, *where in parts if part in SHARED_TYPES])
    with open(BATTLES, encoding="utf-8") as f:
        write(BATTLES_OF_MAPS, battles_of_maps(f.read()))
    with open(os.path.join(TOYS, "names.txt"), "rb") as f:
        names = b"toys\n" + f.read()       # the first line is a title
    for idx in NAMES_OF_TOYS:
        write(idx, names)
