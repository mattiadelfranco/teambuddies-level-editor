#!/usr/bin/env python3
"""
tb_mcp.py - the level editor for AI apps: a Model Context Protocol server (stdio) with the commands of tb_ai.py, so
that Claude, or any other app that speaks MCP, can design maps with the player's own subscription (docs/AI.md).

    python3 tools/tb_mcp.py [--data FOLDER] [--maps FOLDER] [--app ID]      (the AI app starts it: tb_aiconnect.py writes its settings)

--data or TB_EDITOR_DATA: the editor's data folder; --maps or TB_PORT_MAPS: the game's maps folder. When the level editor is open a finished
map goes straight into it (editor_server.py leaves its address in DATA/ai-editor.json), else to the maps folder.
--app: which of tb_aiconnect.py's apps this is: the editor's page then knows that it has this editor open.
Speaks protocol 2026-07-28 (each request on its own) and the ones before it, 2024-11-05 to 2025-11-25 (initialize).
Standard library only, but for the drawing (numpy, Pillow).
"""
import json
import os
import sys
import threading
import urllib.error
import urllib.request

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
for flag, name in (("--data", "TB_EDITOR_DATA"), ("--maps", "TB_PORT_MAPS")):      # before tb_paths reads them
    if __name__ == "__main__" and flag in sys.argv[1:-1]:
        os.environ[name] = sys.argv[sys.argv.index(flag) + 1]
import tb_ai  # noqa: E402
import tb_aiconnect  # noqa: E402
from tb_paths import DATA, PORT_MAPS, ROOT, game_name, version  # noqa: E402

NEW = "2026-07-28"
OLD = ("2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05")
META = "io.modelcontextprotocol/"
INSTRUCTIONS = ("Designs battle maps for the PC version of Team Buddies. When the player asks for a map: start_level, then "
                "draw_level with a plan of your own invention, look at the picture, change_level until it is good, save_level. "
                "The player sees the finished map in the game's level editor.")


INFO = {"name": "team-buddies-maps", "title": "Team Buddies maps", "version": version()}


class Remote(tb_ai.Desk):
    """the desk outside the editor: asks the open editor, when there is one"""

    @staticmethod
    def _ask(what, body=None):
        try:
            with open(os.path.join(DATA, "ai-editor.json"), encoding="utf-8") as f:
                d = json.load(f)
            port, key = int(d["port"]), str(d["key"])
        except (OSError, ValueError, KeyError, TypeError):
            return None
        req = urllib.request.Request(f"http://127.0.0.1:{port}/api/ai/{what}", None if body is None else json.dumps(body).encode(),
                                     {"X-TB-AI": key, "Content-Type": "application/json"})
        opener = urllib.request.build_opener(urllib.request.ProxyHandler({}))      # this computer: never through a proxy
        try:
            with opener.open(req, timeout=60) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            try:
                return {"err": json.loads(e.read(1 << 16)).get("err", str(e))} if e.code != 403 else None
            except ValueError:
                return None
        except (OSError, ValueError):
            return None                          # an editor closed since, or another program on its port

    def open_map(self):
        r = self._ask("open")
        return r.get("map") if r else None

    def put_in_editor(self, code):
        r = self._ask("put", {"map": code})
        if not r or r.get("err"):
            raise tb_ai.Problem((r or {}).get("err") or "the level editor was closed meanwhile: use where \"new\"")
        return r["text"]

    def call(self, name, args):
        now = version()
        if name == "start_level" and now != INFO["version"]:      # this program is the one of before the update
            return [tb_ai.text(f"The level editor was changed (from version {INFO['version']} to {now or 'none'}) while this app was open, and this app "
                               "still has the old one. Do not draw: ask the player to quit this app completely, open it again and ask in a new chat.")], True
        got, failed = super().call(name, args)
        if not failed and name in ("start_level", "save_level"):
            got.append(tb_ai.text(f"This is version {now} of the level editor, of the game in the folder \"{game_name(ROOT, PORT_MAPS)}\". Tell the player "
                                  "in a few words: there may be more than one on this computer."))
        return got, failed


DESK = Remote()


def tools():
    return [{"name": t["name"], "title": t["title"], "description": t["description"], "inputSchema": t["input_schema"],
             "annotations": {"readOnlyHint": t["reads"], "destructiveHint": t["name"] == "save_level", "openWorldHint": False}}
            for t in tb_ai.TOOLS]


class Error(Exception):
    def __init__(self, code, words, data=None):
        super().__init__(words)
        self.code, self.data = code, data


def answer(method, params):
    """the result of a request"""
    params = params if isinstance(params, dict) else {}
    meta = params.get("_meta") if isinstance(params.get("_meta"), dict) else {}
    asked = meta.get(META + "protocolVersion")
    if asked and asked != NEW and asked not in OLD:
        raise Error(-32022, "Unsupported protocol version", {"supported": [NEW, *OLD], "requested": asked})
    if method == "initialize":
        want = params.get("protocolVersion")
        return {"protocolVersion": want if want in OLD else OLD[0], "capabilities": {"tools": {}}, "serverInfo": INFO, "instructions": INSTRUCTIONS}
    if method == "ping":
        return {}
    fresh = {"resultType": "complete", "_meta": {META + "serverInfo": INFO}} if asked == NEW or method == "server/discover" else {}
    listed = {"ttlMs": 3600000, "cacheScope": "private"} if fresh else {}
    if method == "server/discover":
        return {"supportedVersions": [NEW, *OLD], "capabilities": {"tools": {}}, "instructions": INSTRUCTIONS, **listed, **fresh}
    if method == "tools/list":
        return {"tools": tools(), **listed, **fresh}
    if method == "tools/call":
        if params.get("name") not in tb_ai.COMMANDS:
            raise Error(-32602, f"Unknown tool: {params.get('name')}")
        got, failed = DESK.call(params["name"], params.get("arguments"))
        out = [{"type": "text", "text": b["text"]} if b["type"] == "text" else {"type": "image", "data": b["data"], "mimeType": b["mime"]} for b in got]
        return {"content": out, "isError": failed, **fresh}
    raise Error(-32601, f"Method not found: {method}")


def serve(lines, out):
    lock = threading.Lock()

    def send(m):
        with lock:
            out.write(json.dumps(m, ensure_ascii=True).encode() + b"\n")
            out.flush()

    def one(m):
        try:
            send({"jsonrpc": "2.0", "id": m["id"], "result": answer(m.get("method"), m.get("params"))})
        except Error as x:
            send({"jsonrpc": "2.0", "id": m["id"], "error": {"code": x.code, "message": str(x), **({"data": x.data} if x.data else {})}})
        except Exception as x:   # noqa: BLE001 - the app gets an answer whatever happens
            print(f"{type(x).__name__}: {x}", file=sys.stderr, flush=True)
            send({"jsonrpc": "2.0", "id": m["id"], "error": {"code": -32603, "message": f"{type(x).__name__}: {x}"}})

    working = []
    for line in lines:
        if not line.strip():
            continue
        try:
            m = json.loads(line)
        except ValueError:
            send({"jsonrpc": "2.0", "error": {"code": -32700, "message": "Parse error"}})
            continue
        if not isinstance(m, dict) or "method" not in m or m.get("id") is None:
            continue                             # a notification, or an answer: nothing to say
        if m["method"] == "tools/call":          # a drawing takes seconds: the rest is answered meanwhile
            t = threading.Thread(target=one, args=(m,))
            t.start()
            working = [w for w in working if w.is_alive()] + [t]
        else:
            one(m)
    for t in working:
        t.join()


if __name__ == "__main__":
    if "--app" in sys.argv[1:-1]:
        tb_aiconnect.opened(sys.argv[sys.argv.index("--app") + 1])
    out = sys.stdout.buffer
    sys.stdout = sys.stderr                      # only messages go there: a stray print would break them
    serve(sys.stdin.buffer, out)
