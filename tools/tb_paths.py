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
PORT_MAPS = os.environ.get("TB_PORT_MAPS", "")
# TB_EDITOR_WORK: the custom map's own folder (its edit, its ground pictures, its export)
WORK = os.environ.get("TB_EDITOR_WORK", "")
MODS = os.path.join(WORK, "mods") if WORK else os.path.join(DATA, "mods")
CACHE = WORK or DATA   # pictures made from the edit (grounds3d/) and exported packages (export/)
# TB_EDIT_LEVEL: with TB_EDITOR_WORK, the one level (its base map's entry, 0512-0557) the server lets you change
EDIT_LEVEL = os.environ.get("TB_EDIT_LEVEL", "")
