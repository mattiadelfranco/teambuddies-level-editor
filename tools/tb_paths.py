"""tb_paths.py - where the editor's data lives.

The repository's own teambudd/ folder (made by tools/setup.py from your disc image), or TB_EDITOR_DATA: the folder the
PC port's launcher prepares (the game writes estratto/ from the disc with --editor-data, tools/prepare.py unpacks it).

The disc's files there (estratto/, dat_estratto/) are only read. Edits go to MODS: DATA/mods, or with TB_EDITOR_WORK
(the PC port's launcher) WORK/mods, the folder of the one custom map being edited, which the launcher makes again
from that map's .tbmap each time it opens it. The game's own maps are never changed there: a custom map starts as a
copy of one (tb_tbmap.py --new).
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("TB_EDITOR_DATA") or os.path.join(ROOT, "teambudd")
# TB_PORT_MAPS: the PC port's maps folder; with it the editor runs for the launcher (no ISO build, packages go there)
# The player's disc, as the game copies it here. Without one the game writes FILES instead: each of the archive's files as its own battles
# have it, with nothing of the disc's in it. The ground's pictures are small drawings, the models only their measures: the HD look knows
# them and draws them, and it is the only look there is
DISC = os.path.join(DATA, "estratto", "BUDDIES.DAT.orig")
FILES = os.path.join(DATA, "estratto", "files")
TOYS = os.path.join(DATA, "estratto", "toys")       # and with them its drawings of the crates' toys
BATTLES = os.path.join(DATA, "estratto", "battles.txt")   # and the battles that each map has


def has_disc():
    return os.path.exists(DISC)


# The files that the game writes of its own whether there is a disc or not, for what has to come out the same on every PC
# (tb_randommap.py): the PC port's launcher gives their folder to an editor that has a disc. "" none
OURS = os.environ.get("TB_GAME_DATA", "") if has_disc() else DATA

PORT_MAPS = os.environ.get("TB_PORT_MAPS", "")
# TB_EDITOR_WORK: the custom map's own folder (its edit, its ground pictures, its export)
WORK = os.environ.get("TB_EDITOR_WORK", "")
MODS = os.path.join(WORK, "mods") if WORK else os.path.join(DATA, "mods")
CACHE = WORK or DATA   # pictures made from the edit (grounds3d/) and exported packages (export/)
# weapon sets on their own (.tbweapons, tb_weapons.py): the game's weapons/ folder beside its maps/, or the data's
WEAPON_SETS = os.path.join(os.path.dirname(os.path.abspath(PORT_MAPS)), "weapons") if PORT_MAPS else os.path.join(DATA, "weapons")
# TB_EDIT_LEVEL: with TB_EDITOR_WORK, the one level (its base map's entry, 0512-0557) the server lets you change
EDIT_LEVEL = os.environ.get("TB_EDIT_LEVEL", "")


def version(root=ROOT):
    """the version of the editor in a folder, "0" in a checkout of the repository; "" where there is no editor"""
    try:
        with open(os.path.join(root, "VERSION"), encoding="utf-8") as f:
            return f.read(64).strip().lstrip("v") or "0"
    except OSError:
        return "0" if os.path.isdir(os.path.join(root, "tools")) else ""


def game_name(root, maps):
    """the name of the game's folder that an editor belongs to: enough to tell two apart, without where they are"""
    return os.path.basename(os.path.dirname(os.path.abspath(maps) if maps else root))


def level_entry(entry):
    """entry as the 4 digits of one of the game's levels (a folder in dat_estratto/bind), its edit inside MODS; else
    ValueError. Every request that names a level goes through here before a file of it is written or removed: a name
    such as "../.." never reaches os.path.join, shutil.rmtree or copytree, and mods/<entry> is a folder of its own."""
    e = str(entry)
    if not (1 <= len(e) <= 4 and e.isascii() and e.isdigit()):
        raise ValueError(f"not a level: {e[:16]!r}")
    e = e.zfill(4)
    bind = os.path.join(DATA, "dat_estratto", "bind")
    if not os.path.isdir(os.path.join(bind, e)):
        raise ValueError(f"unknown level {e}")
    mods = os.path.realpath(MODS)   # the edit is mods/<e> itself: not a link to elsewhere, to mods or to another level
    if os.path.realpath(os.path.join(MODS, e)) != os.path.join(mods, e):
        raise ValueError(f"level {e}: its edit would be outside its own folder")
    return e
