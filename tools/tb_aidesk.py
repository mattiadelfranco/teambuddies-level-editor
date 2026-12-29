"""The AI's desk inside the open editor (editor_server.py): puts a map tb_ai.py made in place of the one being edited,
keeps the ones before it, and answers the page's AI section and tb_mcp.py. srv: the running editor_server module."""
import json
import os
import secrets
import shutil
import threading

import tb_ai
import tb_aichat
import tb_aiconnect
import tb_tbmap
from tb_paths import DATA, MODS, PORT_MAPS, WORK

BEFORE = os.path.join(WORK, "ai-before") if WORK else ""      # the maps replaced, the newest last
ADDRESS = os.path.join(DATA, "ai-editor.json")                # where tb_mcp.py finds this editor
UNNAMED = ("AI map", "Empty map")                             # names the launcher gives a new map: the AI's take their place


class Desk(tb_ai.Desk):
    def __init__(self, srv):
        self.srv, self.key = srv, secrets.token_hex(24)
        self.chat = tb_aichat.Chat(self)
        self.page_dirty = False                  # the page has changes that are not saved; it says so when that changes
        self.drawing = threading.Lock()

    def announce(self, port):
        """tells tb_mcp.py the address and the key, in a file only this user reads"""
        if not (WORK and self.srv.EDIT_LEVEL):
            return
        try:
            if os.path.lexists(ADDRESS):
                os.remove(ADDRESS)
            fd = os.open(ADDRESS, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"port": port, "key": self.key}, f)
        except OSError:
            pass                                 # the editor works without it; AI apps then save to the maps folder

    # ------------------------------------------------------------ the map --
    def _mark(self):
        folder, names = tb_tbmap.level_files(self.srv.EDIT_LEVEL)
        out = {}
        for n in names:
            with open(os.path.join(folder, n), "rb") as f:
                out[n] = f.read()
        return tb_ai.level_mark(out)

    def open_map(self):
        now = self.srv.custom_map()
        return dict(now, mark=self._mark()) if now else None

    def put_in_editor(self, code):
        if self.page_dirty:
            raise tb_ai.Problem("the player has changes in the editor that are not saved: ask them to press Save map, then try again")
        with self.srv.WORK_LOCK:
            return self._put(code)

    def _put(self, code):
        was = self.srv.custom_map()
        if not was:
            raise tb_ai.Problem("no custom map is open in the editor")
        code_was, _ = self.made_here(dict(was, mark=""))
        given = code_was and tb_ai.info(code_was)["name"] == was["name"]     # a name the player did not choose
        name = "" if given or was["name"].rstrip(" 0123456789") in UNNAMED or was["name"].endswith(" custom") else was["name"]
        os.makedirs(BEFORE, exist_ok=True)
        tb_tbmap.export(was["entry"], os.path.join(BEFORE, f"{len(os.listdir(BEFORE)):03d}.tbmap"))
        new = os.path.join(WORK, "ai-new.tbmap")
        man = tb_ai.package_as(code, new, was["id"], name, was["author"], was["graphics"])
        self._take(new)
        os.remove(new)
        tb_ai.given(was["id"], code, self._mark())
        return f"\"{man['name']}\" is in the level editor now, and in the game's maps. The map that was there can be brought back with \"Bring back the map before\" in the editor's AI section."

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
            old = sorted(os.listdir(BEFORE)) if BEFORE and os.path.isdir(BEFORE) else []
            if not old:
                raise tb_ai.Problem("There is no map to go back to.")
            path = os.path.join(BEFORE, old[-1])
            self._take(path)
            os.remove(path)

    def at_random(self, world, goal, teams=4):
        if not self.drawing.acquire(blocking=False):
            raise tb_ai.Problem("A map is being made already.")
        try:
            return tb_ai.at_random(world, goal, teams)
        finally:
            self.drawing.release()

    # ----------------------------------------------------------- the page --
    def get(self, what, args):
        """an answer for the page (JSON), or bytes of a picture"""
        if what == "state":
            self.page_dirty = args.get("dirty") == "1"
            n = args.get("since", "0")
            return {"session": self.srv.SESSION, "key": tb_aichat.about_key(), "before": len(os.listdir(BEFORE)) if BEFORE and os.path.isdir(BEFORE) else 0,
                    "special": tb_ai.wanted(), "size": tb_ai.size_wanted(), "can": bool(WORK and self.srv.EDIT_LEVEL), **self.chat.since(int(n) if n.isdigit() else 0)}
        if what == "open":
            with self.srv.WORK_LOCK:
                return {"map": self.open_map()}
        if what == "apps":
            return tb_aiconnect.state()
        if what.startswith("picture/"):
            with open(os.path.join(tb_ai.folder(what.split("/", 1)[1]), "small.jpg"), "rb") as f:
                return f.read()
        raise tb_ai.Problem("not found")

    def post(self, what, body):
        if what == "send":
            self.chat.send(str(body.get("text", ""))[:4000].strip())
        elif what == "stop":
            self.chat.stop()
        elif what == "clear":
            if not self.chat.busy:
                self.chat.clear()
        elif what == "key":
            tb_aichat.store(body.get("key"), body.get("model"))
        elif what == "special":
            tb_ai.want(body)
        elif what == "put":
            return {"ok": True, "text": self.put_in_editor(str(body.get("map", "")))}
        elif what == "undo":
            self.undo()
        elif what == "random":
            code = self.at_random(str(body.get("world", "")), str(body.get("goal") or "deathmatch"), body.get("teams", 4))
            self.put_in_editor(code)
        elif what == "connect":
            tb_aiconnect.connect(str(body.get("app") or "claude"))
            return dict(tb_aiconnect.state(), ok=True)
        else:
            raise tb_ai.Problem("not found")
        return {"ok": True}
