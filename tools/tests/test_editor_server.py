"""The editor's server with a browser's connections: python3 -m unittest discover -s tools/tests (no disc needed)."""
import base64
import glob
import json
import os
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import unittest

ROOT = os.path.dirname(os.path.dirname(os.path.dirname(os.path.abspath(__file__))))
# TB_TEST_SERVER: another editor_server.py to run these against (an older one, to see them fail)
SERVER = os.environ.get("TB_TEST_SERVER") or os.path.join(ROOT, "tools", "editor_server.py")
TOKEN = "t" * 32
KEY = "k" * 32


def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0))
        return s.getsockname()[1]


class ServerTest(unittest.TestCase):
    def setUp(self):
        self.data = tempfile.TemporaryDirectory()
        self.addCleanup(self.data.cleanup)
        self.port = free_port()
        self.server = self.start()
        self.assertIn("Editor:", self.server.stdout.readline())

    def start(self, **more):
        env = dict(os.environ, **more, TB_EDITOR_TOKEN=TOKEN, TB_EDITOR_KEYS=KEY, TB_EDITOR_DATA=self.data.name)
        p = subprocess.Popen([sys.executable, SERVER, str(self.port)], env=env, text=True,
                             stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
        self.addCleanup(p.stdout.close)
        self.addCleanup(p.wait)
        self.addCleanup(p.kill)
        return p

    def connect(self):
        s = socket.create_connection(("127.0.0.1", self.port), timeout=5)
        self.addCleanup(s.close)
        return s

    def get(self, path, cookie=True):
        """(status, body) of one request on a connection of its own"""
        s = self.connect()
        s.sendall((f"GET {path} HTTP/1.1\r\nHost: 127.0.0.1:{self.port}\r\n"
                   + (f"Cookie: tb_editor_{self.port}={TOKEN}\r\n" if cookie else "") + "\r\n").encode())
        answer = b""
        while True:
            b = s.recv(65536)
            if not b:
                break
            answer += b
        head, _, body = answer.partition(b"\r\n\r\n")
        return int(head.split()[1]), body

    def test_the_workshop_is_a_page_of_its_own(self):
        title = lambda path: self.get(path)[1].decode().split("<title>")[1].split("</title>")[0]
        self.assertEqual(title("/"), "Team Buddies map editor")
        self.assertNotIn(b"workshop", self.get("/")[1].lower())
        self.assertEqual(title("/weapons?weapon=x"), "Weapon workshop · Team Buddies")
        self.assertEqual(self.get("/weapons", cookie=False)[0], 403)
        self.assertEqual(self.get("/workshop.css")[0], 200)
        self.port = free_port()                  # as the launcher starts it for the workshop alone
        self.assertIn("Editor:", self.start(TB_EDITOR_WEAPONS="1").stdout.readline())
        self.assertEqual(title("/?go=weapons"), "Weapon workshop · Team Buddies")

    def test_the_files_the_hd_look_reads(self):
        bind = lambda name, b: b"BIND" + struct.pack("<I", 1) + name.encode().ljust(32, b"\0") + struct.pack("<II", 48, len(b)) + b
        for name, b in (("0515/MDL.BND", bind("HUT.LOD", b"model")), ("0515/TIM.BND", bind("HUT.TIM", b"picture")),
                        ("1150/GUN.LOD", b"gun"), ("1150/P_SHOT.LOD", b"shot"), ("1150/GUN.TIM", b"paint")):
            path = os.path.join(self.data.name, "dat_estratto", "bind", name)
            os.makedirs(os.path.dirname(path), exist_ok=True)
            with open(path, "wb") as f:
                f.write(b)
        for entry, models, tims in (("0515", [["HUT.LOD", b"model"]], [["HUT.TIM", b"picture"]]), ("1150", [["GUN.LOD", b"gun"]], [["GUN.TIM", b"paint"]])):
            code, body = self.get("/api/files3d/" + entry)
            self.assertEqual(code, 200)
            self.assertEqual({k: [[n, base64.b64decode(b)] for n, b in v] for k, v in json.loads(body).items()}, {"models": models, "tims": tims})
        self.assertEqual(self.get("/api/files3d/0516")[0], 404)
        self.assertEqual(self.get("/api/files3d/..%2f0515")[0], 404)
        self.assertEqual(self.get("/api/files3d/0515", cookie=False)[0], 403)

    def get_together(self, paths, **kw):
        """each path's answer, all asked at once; an exception in place of the ones that got none"""
        out = [None] * len(paths)

        def one(i):
            try:
                out[i] = self.get(paths[i], **kw)
            except OSError as e:
                out[i] = e
        threads = [threading.Thread(target=one, args=(i,)) for i in range(len(paths))]
        for t in threads:
            t.start()
        for t in threads:
            t.join()
        return out

    def test_page_loads_with_silent_connections_open(self):
        for _ in range(12):   # a browser's spare connections, more than the default queue holds
            self.connect()
        files = sorted(glob.glob(os.path.join(ROOT, "web", "js", "*.js")))
        answers = self.get_together(["/js/" + os.path.basename(f) for f in files] + ["/api/config"])
        for path, answer in zip(files, answers):
            with open(path, "rb") as f:
                self.assertEqual(answer, (200, f.read()), path)
        self.assertEqual(answers[-1][0], 200)

    def test_key_opens_the_page_once(self):
        answers = self.get_together([f"/?key={KEY}"] * 12, cookie=False)
        self.assertEqual(sorted(a[0] for a in answers), [303] + [403] * 11)

    def test_port_taken_stops_the_second_server(self):
        second = self.start()
        self.assertNotEqual(second.wait(timeout=20), 0)


class TurnedZoneTest(unittest.TestCase):
    """a crate zone pasted turned (web/js/copythings.js), in its own process: the server reads its settings when imported"""

    def test_a_zone_turns_about_its_centre(self):
        code = ("import sys; sys.path.insert(0, sys.argv[1]); from editor_server import _turned_zone as t, _zone_center as c\n"
                "wide = [z * 128 + x for z in (20, 21) for x in range(10, 16)] + [22 * 128 + 10]\n"    # 6 x 3 half-tiles
                "x, z = c(wide)\n"
                "assert t(wide, (x, z), [x, z, 0, 0]) == sorted(wide)\n"
                "one = t(wide, (x, z), [30, 40.5, 0, 1])\n"
                "xs, zs = [v % 128 for v in one], [v // 128 for v in one]\n"
                "assert len(one) == 13 and (max(xs) - min(xs), max(zs) - min(zs)) == (2, 5), one\n"
                "assert all((zs[i], xs[i]) != (min(zs), max(xs)) for i in range(13))\n"
                "back = one\n"
                "for _ in range(3): back = t(back, c(back), [*c(back), 0, 1])\n"
                "assert len(back) == 13\n"
                "assert len(t(wide, (x, z), [0.5, 40, 0, 1])) < 13\n")                                      # off the map: left out
        got = subprocess.run([sys.executable, "-c", code, os.path.join(ROOT, "tools")], capture_output=True, text=True)
        self.assertEqual(got.returncode, 0, got.stderr)


if __name__ == "__main__":
    unittest.main()
