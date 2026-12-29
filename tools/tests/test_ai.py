"""The AI designer (docs/AI.md) without any AI and without the network: the key, the talk with a stand-in for the API,
the AI apps' settings, who may ask the server; with the disc's data in place, special things on a map too.
python3 -m unittest discover -s tools/tests"""
import json
import os
import subprocess
import sys
import tempfile
import threading
import time
import unittest
import urllib.error
import urllib.request
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
from unittest import mock

TOOLS = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
sys.path.insert(0, TOOLS)
try:
    import numpy as np
except ImportError:
    raise unittest.SkipTest("numpy is not installed")
import tb_ai  # noqa: E402
import tb_aichat  # noqa: E402
import tb_aiconnect  # noqa: E402
from levelgen import extras, make, objectives, plans, save, size  # noqa: E402

KEY = "sk-ant-test-" + "x" * 20 + "9876"


class RoomTest(unittest.TestCase):
    def test_a_big_map_leaves_room_for_the_crates_vehicles(self):
        self.assertIn("Up to 14 turrets and vehicles in all", tb_ai.guide(120))
        self.assertIn("Up to 14 turrets and vehicles in all", tb_ai.guide(72))

    def test_the_picture_of_every_size_is_made_of_whole_dots(self):
        for side in size.SIZES:
            self.assertEqual(64 % save.dots(side), 0, side)
            self.assertLessEqual(save.dots(side) * side, 2048)

    def test_twelve_teams_have_a_colour_each(self):
        self.assertEqual(len(set(save.TEAMS)), max(objectives.MOST_TEAMS.values()))


class Api(BaseHTTPRequestHandler):
    """answers with what the test put in server.answers, keeps what it was asked"""

    def log_message(self, *a):
        pass

    def do_POST(self):
        self.server.asked.append((self.headers.get("x-api-key"), json.loads(self.rfile.read(int(self.headers["content-length"])))))
        code, body = self.server.answers.pop(0)
        b = json.dumps(body).encode()
        self.send_response(code)
        self.send_header("Content-Length", str(len(b)))
        self.end_headers()
        self.wfile.write(b)


def answer(content, why="end_turn"):
    return 200, {"model": "claude-opus-5-6", "content": content, "stop_reason": why,
                 "usage": {"input_tokens": 1000, "output_tokens": 1000, "cache_creation_input_tokens": 0, "cache_read_input_tokens": 1000}}


class Desk:
    def __init__(self):
        self.did = []

    def call(self, name, args):
        self.did.append((name, args))
        return [tb_ai.text("done")], False


class ChatTest(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        self.api = ThreadingHTTPServer(("127.0.0.1", 0), Api)
        self.api.asked, self.api.answers = [], []
        threading.Thread(target=self.api.serve_forever, daemon=True).start()
        self.addCleanup(self.api.server_close)
        self.addCleanup(self.api.shutdown)
        for name, v in (("KEY_FILE", os.path.join(d.name, "ai-key.json")), ("URL", f"http://127.0.0.1:{self.api.server_port}/")):
            p = mock.patch.object(tb_aichat, name, v)
            p.start()
            self.addCleanup(p.stop)
        self.desk = Desk()
        self.chat = tb_aichat.Chat(self.desk)

    def talk(self, words):
        self.chat.send(words)
        end = time.time() + 10
        while self.chat.busy and time.time() < end:
            time.sleep(.01)
        self.assertFalse(self.chat.busy)
        return self.chat.since(0)

    def test_key_stays_here(self):
        with self.assertRaises(tb_aichat.Refused):
            self.chat.send("hello")
        for wrong in ("hello", "sk-ant-a b", "sk-ant-è"):
            with self.assertRaises(tb_aichat.Refused):
                tb_aichat.store(wrong)
        tb_aichat.store(f" {KEY}\n", "claude-sonnet-5-6")
        self.assertNotIn(KEY, json.dumps(tb_aichat.about_key()))
        self.assertEqual((tb_aichat.about_key()["end"], tb_aichat.about_key()["model"]), ("9876", "claude-sonnet-5-6"))
        if os.name != "nt":
            self.assertEqual(os.stat(tb_aichat.KEY_FILE).st_mode & 0o777, 0o600)
        tb_aichat.store("")
        with open(tb_aichat.KEY_FILE) as f:
            self.assertNotIn("sk-ant", f.read())

    def test_uses_its_tools_and_goes_on(self):
        tb_aichat.store(KEY)
        self.api.answers += [answer([{"type": "thinking", "thinking": "A fort.", "signature": "s"},
                                     {"type": "tool_use", "id": "t1", "name": "start_level", "input": {"world": "snow"}}], "tool_use"),
                             answer([{"type": "text", "text": "Here it is."}])]
        got = self.talk("a fort")
        self.assertEqual([(s["who"], s["text"]) for s in got["said"]], [("you", "a fort"), ("note", "A fort."), ("ai", "Here it is.")])
        self.assertEqual(self.desk.did, [("start_level", {"world": "snow"})])
        self.assertAlmostEqual(got["spent"], 2 * (.004 + .02 + .0002))
        self.assertEqual({k for k, _ in self.api.asked}, {KEY})
        self.api.answers.append(answer([{"type": "text", "text": "Changed."}]))
        self.talk("more ice")
        first, last = self.api.asked[0][1]["messages"], self.api.asked[-1][1]["messages"]
        self.assertEqual(last[:len(first)], first)                 # only added to: the cache and the API count on it
        self.assertEqual([m["role"] for m in last], ["user", "assistant", "user", "assistant", "user"])

    def test_says_what_went_wrong(self):
        tb_aichat.store(KEY)
        self.api.answers.append((401, {"error": {"type": "authentication_error", "message": "invalid"}}))
        got = self.talk("a fort")
        self.assertEqual(got["said"][-1]["who"], "problem")
        self.assertIn("API key", got["said"][-1]["text"])
        self.assertEqual(self.chat.messages, [])                   # the next message starts clean
        self.api.answers.append(answer([], "refusal"))
        self.assertEqual(self.talk("again")["said"][-1]["who"], "problem")


class AppsTest(unittest.TestCase):
    def setUp(self):
        d = tempfile.TemporaryDirectory()
        self.addCleanup(d.cleanup)
        for p in (mock.patch.object(tb_aiconnect, "OPENED", d.name), mock.patch.dict(os.environ, {"CLAUDE_CONFIG_DIR": d.name})):
            p.start()
            self.addCleanup(p.stop)
        self.home = d.name

    def claude(self):
        return tb_aiconnect.state()["apps"][0]

    def test_an_app_has_to_be_opened_again(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(tb_aiconnect, "claude_folders", lambda: [d]):
            tb_aiconnect.connect()
            self.assertIs(self.claude()["opened"], False)
            tb_aiconnect.opened("claude")
            self.assertIs(self.claude()["opened"], True)
            tb_aiconnect.connect()                                 # again: it has it open still
            self.assertIs(self.claude()["opened"], True)
            with mock.patch.object(tb_aiconnect, "version", lambda *_: "9.9.9"):
                self.assertIs(self.claude()["opened"], False)      # the editor was updated since
            path = os.path.join(d, "claude_desktop_config.json")
            with open(path, "w") as f:                             # added by hand: which app it is, nobody knows
                json.dump({"mcpServers": {tb_aiconnect.NAME: tb_aiconnect.server()}}, f)
            self.assertIs(self.claude()["connected"], True)
            self.assertIsNone(self.claude()["opened"])

    def test_an_app_with_another_editor(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(tb_aiconnect, "claude_folders", lambda: [d]):
            game = os.path.join(d, "Old game")
            root = os.path.join(game, "leveleditor", "editor")
            os.makedirs(os.path.join(root, "tools"))
            with open(os.path.join(root, "VERSION"), "w") as f:
                f.write("v0.4.3\n")
            old = {"command": "python3", "args": [os.path.join(root, "tools", "tb_mcp.py"), "--data", "x", "--maps", os.path.join(game, "maps")]}
            path = os.path.join(d, "claude_desktop_config.json")
            with open(path, "w") as f:
                json.dump({"mcpServers": {tb_aiconnect.NAME: old}}, f)
            tb_aiconnect.opened("claude")                          # of an earlier time with this editor
            now = self.claude()
            self.assertFalse(now["connected"])
            self.assertEqual(now["other"], {"version": "0.4.3", "game": "Old game", "same": False})
            tb_aiconnect.connect()
            self.assertIsNone(self.claude()["other"])
            self.assertIs(self.claude()["opened"], False)
            moved = tb_aiconnect.server("claude")
            moved["args"][2] = "elsewhere"                         # this editor, with the files of another folder
            with open(path, "w") as f:
                json.dump({"mcpServers": {tb_aiconnect.NAME: moved}}, f)
            self.assertTrue(self.claude()["other"]["same"])
            with open(path, "w") as f:
                json.dump({"mcpServers": {tb_aiconnect.NAME: {"command": "gone", "args": ["/no/leveleditor/editor/tools/tb_mcp.py"]}}}, f)
            self.assertEqual(self.claude()["other"]["version"], "")
            with open(path, "w") as f:
                json.dump({"mcpServers": {tb_aiconnect.NAME: {"command": 5, "args": "x"}}}, f)
            self.assertFalse(self.claude()["connected"])

    def test_claude_code_gets_the_other_one_removed(self):
        self.assertEqual(tb_aiconnect.state()["line"].count("claude mcp"), 1)
        with open(os.path.join(self.home, ".claude.json"), "w") as f:
            json.dump({"mcpServers": {tb_aiconnect.NAME: {"command": "x", "args": ["/old/editor/tools/tb_mcp.py"]}}}, f)
        self.assertTrue(tb_aiconnect.state()["line"].startswith("claude mcp remove --scope user team-buddies\nclaude mcp add"))

    def test_says_which_editor_it_is(self):
        import tb_mcp
        done = [tb_ai.text("done")]
        with mock.patch.object(tb_ai.Desk, "call", lambda *_: (list(done), False)):
            for name, told in (("start_level", True), ("save_level", True), ("look_closer", False)):
                got, failed = tb_mcp.DESK.call(name, {})
                self.assertFalse(failed)
                self.assertEqual("version" in got[-1]["text"], told, name)
            with mock.patch.object(tb_mcp, "version", lambda: "9.9.9"):      # updated while the app was open
                got, failed = tb_mcp.DESK.call("start_level", {})
                self.assertTrue(failed)
                self.assertIn("quit this app", got[0]["text"])
                self.assertFalse(tb_mcp.DESK.call("save_level", {})[1])      # what was begun can be finished

    def test_keeps_what_claude_had(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(tb_aiconnect, "claude_folders", lambda: [d]):
            path = os.path.join(d, "claude_desktop_config.json")
            had = {"theme": "dark", "mcpServers": {"other": {"command": "x"}}}
            with open(path, "w") as f:
                json.dump(had, f)
            self.assertFalse(tb_aiconnect.state()["apps"][0]["connected"])
            tb_aiconnect.connect()
            self.assertTrue(tb_aiconnect.state()["apps"][0]["connected"])
            with open(path) as f:
                now = json.load(f)
            self.assertEqual(now["mcpServers"].pop(tb_aiconnect.NAME), tb_aiconnect.server("claude"))
            self.assertEqual(now, had)
            with open(path + ".before-team-buddies") as f:
                self.assertEqual(json.load(f), had)
            with open(path, "w") as f:
                f.write("{ not json")
            with self.assertRaises(ValueError):
                tb_aiconnect.connect()
            with open(path) as f:
                self.assertEqual(f.read(), "{ not json")

    def test_other_apps(self):
        toml = 'model = "x"  # mine\n\n[mcp_servers.other]\ncommand = "y"\n\n[mcp_servers.team-buddies]\ncommand = "old"\n\n[mcp_servers.team-buddies.env]\nA = "1"\n\n[tui]\nsound = true\n'
        with tempfile.TemporaryDirectory() as d, mock.patch.dict(os.environ, {"HOME": d, "USERPROFILE": d, "CODEX_HOME": "", "COPILOT_HOME": ""}):
            self.assertFalse(any(a["here"] for a in tb_aiconnect.state()["apps"] if a["id"] != "claude"))
            with self.assertRaises(ValueError):
                tb_aiconnect.connect("chatgpt")
            for f in (".codex", ".cursor", ".gemini", ".copilot", ".lmstudio"):
                os.mkdir(os.path.join(d, f))
            path = os.path.join(d, ".codex", "config.toml")
            with open(path, "w") as f:
                f.write(toml)
            os.chmod(path, 0o600)
            for a in ("chatgpt", "grok", "antigravity", "copilot", "lmstudio"):
                with self.subTest(a):
                    if a == "chatgpt" and sys.version_info < (3, 11):
                        continue
                    tb_aiconnect.connect(a)
                    tb_aiconnect.connect(a)
                    self.assertTrue(next(x for x in tb_aiconnect.state()["apps"] if x["id"] == a)["connected"])
            if sys.version_info >= (3, 11):
                with open(path) as f:
                    now = f.read()
                self.assertEqual(now.count("team-buddies]"), 1)
                self.assertTrue(now.startswith('model = "x"  # mine\n\n[mcp_servers.other]\ncommand = "y"\n\n[tui]\nsound = true\n'))
                self.assertEqual(os.stat(path).st_mode & 0o77, 0)

    def test_mcp_server_answers(self):
        with tempfile.TemporaryDirectory() as d:
            asks = [{"jsonrpc": "2.0", "id": 1, "method": "initialize", "params": {"protocolVersion": "2025-06-18", "capabilities": {}, "clientInfo": {"name": "t", "version": "1"}}},
                    {"jsonrpc": "2.0", "method": "notifications/initialized"}, {"jsonrpc": "2.0", "id": 2, "method": "tools/list"},
                    {"jsonrpc": "2.0", "id": 3, "method": "tools/call", "params": {"name": "start_level", "arguments": {}}}]
            r = subprocess.run([sys.executable, os.path.join(TOOLS, "tb_mcp.py"), "--data", d, "--app", "claude"], input="".join(json.dumps(a) + "\n" for a in asks),
                               capture_output=True, text=True, timeout=60)
            said = {m["id"]: m["result"] for m in map(json.loads, r.stdout.splitlines())}
            self.assertEqual(os.listdir(os.path.join(d, "ai-apps")), ["claude.json"])
        self.assertEqual([t["name"] for t in said[2]["tools"]], list(tb_ai.COMMANDS))
        self.assertTrue(said[3]["isError"])                        # no disc's data in that folder: said in words
        self.assertIn("level editor", said[3]["content"][0]["text"])


class DoorTest(unittest.TestCase):
    """the editor's own address: a page of another site, or a program without the key, gets nothing"""

    def test_needs_the_key(self):
        from test_editor_server import SERVER, free_port
        with tempfile.TemporaryDirectory() as d:
            port = free_port()
            env = dict(os.environ, TB_EDITOR_TOKEN="t" * 32, TB_EDITOR_KEYS="k" * 32, TB_EDITOR_DATA=d, TB_EDITOR_WORK=os.path.join(d, "work"), TB_EDIT_LEVEL="0518")
            p = subprocess.Popen([sys.executable, SERVER, str(port)], env=env, text=True, stdout=subprocess.PIPE, stderr=subprocess.STDOUT)
            try:
                p.stdout.readline()
                with open(os.path.join(d, "ai-editor.json")) as f:
                    at = json.load(f)
                self.assertEqual(at["port"], port)

                def code(path, **headers):
                    try:
                        with urllib.request.urlopen(urllib.request.Request(f"http://127.0.0.1:{port}{path}", headers={k.replace("_", "-"): v for k, v in headers.items()})) as r:
                            return r.status
                    except urllib.error.HTTPError as e:
                        return e.code
                self.assertEqual(code("/api/ai/open"), 403)
                self.assertEqual(code("/api/ai/open", X_TB_AI="no"), 403)
                self.assertNotEqual(code("/api/ai/open", X_TB_AI=at["key"]), 403)
                self.assertEqual(code("/api/ai/open", X_TB_AI=at["key"], Origin="http://example.com"), 403)
                self.assertEqual(code("/api/ai/state", X_TB_AI=at["key"]), 403)      # the talk is the page's alone
                self.assertEqual(code("/api/config", X_TB_AI=at["key"]), 403)
            finally:
                p.kill()
                p.wait()
                p.stdout.close()


class SpecialTest(unittest.TestCase):
    def test_ticks(self):
        with tempfile.TemporaryDirectory() as d, mock.patch.object(tb_ai, "SPECIAL", os.path.join(d, "s.json")):
            self.assertEqual(set(tb_ai.wanted()), set(extras.KINDS))
            tb_ai.want({"auto": False, "nonsense": True})
            self.assertEqual({k for k, on in tb_ai.wanted().items() if not on}, {"auto", "bigpads"})
            tb_ai.want({"bigpads": True})
            self.assertTrue(tb_ai.wanted()["bigpads"])

    def test_plans(self):
        plan = {"world": "snow", "bases": [[12, 12], [52, 12]], "crates": [[32, 32]]}
        plans.check(dict(plan, turrets=[{"turret": "ice", "at": [20, 20], "auto": True}], jumps=[{"from": [10, 30], "to": [30, 40]}],
                         powerups=[{"at": [32, 20], "drops": ["shield"], "every": 40}]))
        for wrong in ({"turrets": [{"turret": "water", "at": [1, 1]}]}, {"powerups": [{"at": [32, 20], "drops": ["luck"]}]}, {"jumps": [{"from": [1, 1]}]},
                      {"pads": 4}, {"pads": 3, "goal": "bombball"}):
            with self.assertRaises(ValueError):
                plans.check(dict(plan, **wrong))

    def test_pads(self):
        plan = {"world": "snow", "bases": [[12, 12], [52, 12]], "crates": [[32, 32]]}
        self.assertEqual(plans.check(dict(plan, pads=3))["pads"], 3)

    def test_facing(self):
        self.assertEqual([extras.facing(*d) for d in ((0, -1), (1, 0), (0, 1), (-1, 0))], [0, 1024, 2048, 3072])

    @unittest.skipUnless(os.path.isdir(tb_ai.BIND), "the disc's levels are not here (tools/setup.py)")
    def test_random_maps_have_them(self):
        for world, goal, want in (("snow", "deathmatch", {"manual", "auto", "vehicles", "jumps", "powerups"}), ("desert", "bombball", {"items", "powerups"})):
            kit = make.kit_for(tb_ai.BIND, world, goal=goal, jumps="jumps" in want)
            b, _, _ = make.make(kit, 3, 4, 5, goal=goal, special=want)
            self.assertEqual(extras.got(b.canvas), want)
            for t in b.canvas.turrets:                             # a gun that fires by itself guards the base it is near
                if t.kind in [a for _, a in extras.TURRETS.values()]:
                    (near, _), (next_, _) = extras.owners(b.canvas.pads, t.x, t.z)[:2]
                    self.assertGreaterEqual(next_, max(extras.NEAR, near + 3))
            self.assertTrue(np.array(b.canvas.powerups).shape[0] % 2 == 0)


if __name__ == "__main__":
    unittest.main()
