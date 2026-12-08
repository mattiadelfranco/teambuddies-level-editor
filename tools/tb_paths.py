"""tb_paths.py - where the editor's data lives.

The repository's own teambudd/ folder (made by tools/setup.py from your disc image), or TB_EDITOR_DATA: the folder the
PC port's launcher prepares (the game writes estratto/ from the disc with --editor-data, tools/prepare.py unpacks it).
"""
import os

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA = os.environ.get("TB_EDITOR_DATA") or os.path.join(ROOT, "teambudd")
# TB_PORT_MAPS: the PC port's maps folder; with it the editor runs for the launcher (no ISO build, packages go there)
PORT_MAPS = os.environ.get("TB_PORT_MAPS", "")
