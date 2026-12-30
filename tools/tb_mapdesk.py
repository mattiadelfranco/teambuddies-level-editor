"""Puts a map made here (tb_shelf.py), by an AI or at random, in place of the one open in the editor, and keeps the ones before it.
srv: the running editor_server module."""
import os
import shutil

import tb_shelf
import tb_tbmap
from tb_paths import MODS, WORK
from tb_shelf import Problem

BEFORE = os.path.join(WORK, "ai-before") if WORK else ""      # the maps replaced, the newest last
UNNAMED = ("AI map", "Empty map", "Random map")               # names the launcher gives a new map: a map made here has a better one


class MapDesk:
    def __init__(self, srv):
        self.srv = srv

    def can(self):
        """is this the launcher's editor, with one custom map open?"""
        return bool(WORK and self.srv.EDIT_LEVEL)

    def _mark(self):
        folder, names = tb_tbmap.level_files(self.srv.EDIT_LEVEL)
        out = {}
        for n in names:
            with open(os.path.join(folder, n), "rb") as f:
                out[n] = f.read()
        return tb_shelf.level_mark(out)

    def open_map(self):
        """the custom map that is open, {"id", "name", ..., "mark"}; None when there is none"""
        now = self.srv.custom_map()
        return dict(now, mark=self._mark()) if now else None

    def before(self):
        """how many maps there are to go back to"""
        return len(os.listdir(BEFORE)) if BEFORE and os.path.isdir(BEFORE) else 0

    def put(self, code):
        """a map of the shelf in place of the open one, which stays as it was in the name of a player who chose one; its name"""
        with self.srv.WORK_LOCK:
            was = self.srv.custom_map()
            if not was:
                raise Problem("no custom map is open in the editor")
            code_was, _ = tb_shelf.made_here(was)
            given = code_was and tb_shelf.info(code_was)["name"] == was["name"]     # a name the player did not choose
            name = "" if given or was["name"].rstrip(" 0123456789") in UNNAMED or was["name"].endswith(" custom") else was["name"]
            os.makedirs(BEFORE, exist_ok=True)
            tb_tbmap.export(was["entry"], os.path.join(BEFORE, f"{len(os.listdir(BEFORE)):03d}.tbmap"))
            new = os.path.join(WORK, "new-map.tbmap")
            drawn = "code" in tb_shelf.info(code)                # a random map: on the game's own ground, which only the HD look draws
            man = tb_shelf.package_as(code, new, was["id"], name, was["author"], "hd" if drawn else was["graphics"])
            self._take(new)
            os.remove(new)
            tb_shelf.given(was["id"], code, self._mark())
            return man["name"]

    def _take(self, path):
        """a package in place of the map being edited; its files are the only edit there is (one map a server)"""
        keep = MODS + "-before"
        shutil.rmtree(keep, ignore_errors=True)
        os.replace(MODS, keep)
        try:
            os.makedirs(MODS)
            entry = tb_tbmap.import_(path)["entry"]
        except Exception:
            shutil.rmtree(MODS, ignore_errors=True)
            os.replace(keep, MODS)
            raise
        shutil.rmtree(keep, ignore_errors=True)
        self.srv.EDIT_LEVEL = entry
        self.srv.SESSION = os.urandom(8).hex()   # a page with the map before can't save over this one: it loads again
        self.srv.export_to_game(entry)

    def undo(self):
        with self.srv.WORK_LOCK:
            if not self.before():
                raise Problem("There is no map to go back to.")
            path = os.path.join(BEFORE, max(os.listdir(BEFORE)))
            self._take(path)
            os.remove(path)
