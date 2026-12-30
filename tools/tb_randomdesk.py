"""The Random way of the page's Generate section inside the open editor (editor_server.py): runs tb_randommap.py, a program of its own that the player
can stop, and says how far it is. The map waits on the shelf until the page asks for it in place of the one that is open."""
import os
import secrets
import subprocess
import sys
import threading

import tb_mapcode
import tb_randommap
import tb_shelf
from tb_paths import OURS
from tb_shelf import Problem

HERE = os.path.dirname(os.path.abspath(__file__))


class RandomDesk:
    def __init__(self, maps):
        self.maps = maps                         # tb_mapdesk.MapDesk
        self.lock = threading.Lock()
        self.work = None                         # the program that is making a map
        self.done, self.of = 0, tb_randommap.STEPS
        self.err, self.ready = "", ""            # why there is no map; the map just made

    def make(self, body):
        """starts a map: from a code, or from the choices of the page and a word, a number or nothing for the seed"""
        if not OURS or not self.maps.can():
            raise Problem("Random maps need the level editor to be opened from the launcher of a newer Team Buddies Online.")
        typed = str(body.get("seed") or "").strip()[:80]
        check = None
        if tb_mapcode.is_code(typed):
            c, check = tb_mapcode.decode(typed)
        else:
            c = tb_randommap.choose(tb_mapcode.seed_of(typed) if typed else secrets.randbelow(tb_mapcode.SEEDS), min(max(int(body.get("crazy", 0)), 0), 4),
                                    *self._known(body), body.get("special") or ())
        with self.lock:
            if self.work:
                raise Problem("A map is being made already.")
            out = os.path.join(tb_shelf.SHELF, "new-" + secrets.token_hex(4))
            self.done, self.err, self.ready = 0, "", ""
            self.work = subprocess.Popen(
                [sys.executable, os.path.join(HERE, "tb_randommap.py"), c.world, c.goal, str(c.teams), str(c.size), str(c.crazy), ",".join(sorted(c.special)), str(c.seed), out],
                env=dict(os.environ, TB_EDITOR_DATA=OURS), stdin=subprocess.DEVNULL, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True,
                creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0))
            threading.Thread(target=self._follow, args=(self.work, out, check), daemon=True).start()

    @staticmethod
    def _known(body):
        """(world, goal, size, teams) of the page, each one of those there are or left open"""
        world, goal, size, teams = str(body.get("world") or ""), str(body.get("goal") or ""), int(body.get("size") or 0), int(body.get("teams") or 0)
        if world and world not in tb_mapcode.WORLDS or goal and goal not in tb_mapcode.GOALS or size and size not in tb_mapcode.SIZES or teams and teams not in range(2, 13, 2):
            raise Problem("not one of the choices")
        return world, goal, size, teams

    def _follow(self, work, out, check):
        said = []
        errors = threading.Thread(target=lambda: said.extend(work.stderr), daemon=True)
        errors.start()
        for line in work.stdout:
            if line.startswith("PROGRESS "):
                self.done = int(line.split()[1])
        failed = work.wait()
        errors.join()
        with self.lock:
            if self.work is not work:            # stopped by the player
                failed = -1
            elif failed:
                why = said[-1].strip() if said else ""
                self.err = "No map came out of these choices: try another seed." if "Failed" in why else f"The map could not be made. {why}"[:300]
            else:
                path = os.path.join(out, "info.json")
                made = tb_shelf.stored(path)
                if check is not None and tb_mapcode.decode(made["code"])[1] != check:      # it did not come out as its code says
                    tb_shelf.stored(path, dict(made, other=True))
                self.ready = tb_shelf.adopt(out)
            self.work = None if self.work is work else self.work
        if failed:
            tb_shelf.forget(out)

    def stop(self):
        with self.lock:
            work, self.work = self.work, None
        if work:
            work.terminate()

    def state(self):
        with self.maps.srv.WORK_LOCK:
            now = self.maps.open_map()
        code, changed = tb_shelf.made_here(now) if now else ("", False)
        here = tb_shelf.info(code) if code else {}
        return {"can": bool(OURS and self.maps.can()), "busy": bool(self.work), "done": self.done, "of": self.of, "err": self.err,
                "ready": bool(self.ready),
                "open": {"code": here["code"], "rules": here["rules"], "other": here.get("other", False), "changed": changed} if here.get("code") else None,
                "before": self.maps.before()}

    # ----------------------------------------------------------- the page --
    def get(self, what, _args):
        if what == "state":
            return self.state()
        if what == "limits":
            return tb_randommap.limits()
        if what.startswith("picture/"):
            return tb_shelf.small_picture(what.split("/", 1)[1])
        raise Problem("not found")

    def post(self, what, body):
        if what == "make":
            self.make(body)
        elif what == "stop":
            self.stop()
        elif what == "put":                      # the page has kept what was not saved, or the player gave it up
            self.maps.put(self.ready)
            self.ready = ""
        elif what == "undo":
            self.maps.undo()
        else:
            raise Problem("not found")
        return {"ok": True}
