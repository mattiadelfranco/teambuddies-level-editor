"""The AI's desk inside the open editor (editor_server.py): answers the With AI way of the page's Generate section and tb_mcp.py."""
import json
import os
import secrets

import tb_ai
import tb_aichat
import tb_aiconnect
import tb_shelf
from tb_paths import DATA

ADDRESS = os.path.join(DATA, "ai-editor.json")                # where tb_mcp.py finds this editor


class Desk(tb_ai.Desk):
    def __init__(self, srv, maps):
        self.srv, self.maps, self.key = srv, maps, secrets.token_hex(24)      # maps: tb_mapdesk.MapDesk
        self.chat = tb_aichat.Chat(self)
        self.page_dirty = False                  # the page has changes that are not saved; it says so when that changes

    def announce(self, port):
        """tells tb_mcp.py the address and the key, in a file only this user reads"""
        if not self.maps.can():
            return
        try:
            if os.path.lexists(ADDRESS):
                os.remove(ADDRESS)
            fd = os.open(ADDRESS, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
            with os.fdopen(fd, "w", encoding="utf-8") as f:
                json.dump({"port": port, "key": self.key}, f)
        except OSError:
            pass                                 # the editor works without it; AI apps then save to the maps folder

    def open_map(self):
        return self.maps.open_map()

    def put_in_editor(self, code):
        if self.page_dirty:
            raise tb_ai.Problem("the player has changes in the editor that are not saved: ask them to press Save map, then try again")
        name = self.maps.put(code)
        return f"\"{name}\" is in the level editor now, and in the game's maps. The map that was there can be brought back with \"Bring back the map before\" in the editor's Generate section, With AI."

    # ----------------------------------------------------------- the page --
    def get(self, what, args):
        """an answer for the page (JSON), or bytes of a picture"""
        if what == "state":
            self.page_dirty = args.get("dirty") == "1"
            n = args.get("since", "0")
            return {"session": self.srv.SESSION, "key": tb_aichat.about_key(), "before": self.maps.before(),
                    "special": tb_ai.wanted(), "size": tb_ai.size_wanted(), "can": self.maps.can(), **self.chat.since(int(n) if n.isdigit() else 0)}
        if what == "open":
            with self.srv.WORK_LOCK:
                return {"map": self.open_map()}
        if what == "apps":
            return tb_aiconnect.state()
        if what.startswith("picture/"):
            return tb_shelf.small_picture(what.split("/", 1)[1])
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
            self.maps.undo()
        elif what == "connect":
            tb_aiconnect.connect(str(body.get("app") or "claude"))
            return dict(tb_aiconnect.state(), ok=True)
        else:
            raise tb_ai.Problem("not found")
        return {"ok": True}
