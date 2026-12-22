"""The editor's own AI box: a talk with Claude, with the player's API key, that designs the map with tb_ai.py's commands.

The key is the player's: it stays in DATA/ai-key.json on their computer (readable by them alone), goes only to
api.anthropic.com, and is never sent to the page, logged or put in a map. Standard library only, as the rest of the
server: the Messages API is one POST (docs: https://platform.claude.com/docs/en/api/messages).
"""
import json
import os
import ssl
import threading
import time
import urllib.error
import urllib.request

import tb_ai
from tb_paths import DATA

URL = os.environ.get("TB_AI_URL", "https://api.anthropic.com/v1/messages")   # another address: the tests' own server
KEY_FILE = os.path.join(DATA, "ai-key.json")
# id: (name, dollars per million tokens: in, out, cache written, cache read), as listed in December 2026
MODELS = {
    "claude-opus-5-6": ("Claude Opus 5.6", (4, 20, 5, .2)),
    "claude-sonnet-5-6": ("Claude Sonnet 5.6", (2, 10, 2.5, .1)),
}
ROUNDS = 16           # answers of the AI to one message of the player's, at most
SYSTEM = """You are inside the level editor of the PC version of Team Buddies, in a box beside the map. The player tells you \
what map they want, or asks you to surprise them, and you design it with your tools and put it in the editor. Work on your \
own to the end: do not ask before starting, choose what they left open. When they ask for a change, change the map you made \
(change_level), do not start another. A map you save takes the place of the one in the editor, which they can get back with \
one click. At the end answer in the player's language, in two to four short plain sentences: what the map is and how it \
plays. No lists, no codes, no JSON, no markdown."""


class Refused(Exception):
    """what went wrong, in words for the player"""


# ---------------------------------------------------------------- the key --
def saved():
    try:
        with open(KEY_FILE, encoding="utf-8") as f:
            d = json.load(f)
        return d if isinstance(d, dict) else {}
    except (OSError, ValueError):
        return {}


def store(key=None, model=None):
    """keeps the key (\"\": forgets it) and the model"""
    d = saved()
    if model is not None:
        if model not in MODELS:
            raise Refused("unknown model")
        d["model"] = model
    if key is not None:
        key = key.strip()
        if key and (len(key) > 400 or not key.isascii() or any(c.isspace() for c in key) or not key.startswith("sk-ant-")):
            raise Refused("That is not a Claude API key: it starts with sk-ant-.")
        d["key"] = key
    if not d.get("key"):
        d.pop("key", None)
    new = KEY_FILE + ".new"
    if os.path.lexists(new):
        os.remove(new)
    fd = os.open(new, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w", encoding="utf-8") as f:
        json.dump(d, f)
    os.replace(new, KEY_FILE)


def about_key():
    """what the page may know: is there a key, its last letters, the model"""
    d = saved()
    k = d.get("key", "")
    return {"has": bool(k), "end": k[-4:] if k else "", "model": d.get("model", next(iter(MODELS))),
            "models": [{"id": i, "name": n} for i, (n, _) in MODELS.items()]}


# ------------------------------------------------------------ the request --
def _tls():
    """the computer's certificates: the editor's own Python does not find them on every Linux"""
    ctx = ssl.create_default_context()
    if not ctx.cert_store_stats()["x509_ca"]:
        for p in ("/etc/ssl/cert.pem", "/etc/ssl/certs/ca-certificates.crt", "/etc/pki/tls/certs/ca-bundle.crt", "/etc/ssl/ca-bundle.pem"):
            if os.path.exists(p):
                ctx.load_verify_locations(p)
                break
    return ctx


def _why(code, body):
    kind = (body.get("error") or {}).get("type", "")
    said = (body.get("error") or {}).get("message", "")
    if code == 401:
        return "Claude did not accept the API key. Check it, or make a new one at platform.claude.com."
    if "credit" in said.lower() or kind == "billing_error":
        return "The API key's account has no credit left. Add some at platform.claude.com, under Billing."
    if code == 429:
        return "Too many requests for this key right now. Wait a minute and try again."
    if code in (403, 404):
        return f"This key can't use that model: {said[:200]}"
    if code >= 500:
        return "Claude is busy or not answering right now. Try again in a minute."
    return f"Claude refused the request: {said[:300] or code}"


def ask(key, body):
    """one answer of the Messages API; Refused says why not"""
    data = json.dumps(body).encode()
    for wait in (2, 8, None):
        req = urllib.request.Request(URL, data, {
            "content-type": "application/json", "x-api-key": key, "anthropic-version": "2026-10-21",
            "anthropic-beta": "server-side-fallback-2026-07-01,thinking-display-updates-2026-08-18"})
        try:
            with urllib.request.urlopen(req, timeout=600, context=_tls() if URL.startswith("https:") else None) as r:
                return json.load(r)
        except urllib.error.HTTPError as e:
            try:
                got = json.loads(e.read(1 << 16))
            except ValueError:
                got = {}
            if wait is None or e.code not in (429, 500, 502, 503, 529):
                raise Refused(_why(e.code, got if isinstance(got, dict) else {})) from None
        except (urllib.error.URLError, OSError, ValueError) as e:
            if wait is None:
                raise Refused(f"Claude can't be reached: {getattr(e, 'reason', e)}. Is the computer online?") from None
        time.sleep(wait)


def cost(model, usage):
    """dollars of one answer"""
    a, b, c, d = MODELS.get(model, MODELS["claude-opus-5-6"])[1]
    n = [usage.get(k) or 0 for k in ("input_tokens", "output_tokens", "cache_creation_input_tokens", "cache_read_input_tokens")]
    return (n[0] * a + n[1] * b + n[2] * c + n[3] * d) / 1e6


def _content(blocks):
    """tb_ai's answer as the API's"""
    return [{"type": "text", "text": b["text"]} if b["type"] == "text" else
            {"type": "image", "source": {"type": "base64", "media_type": b["mime"], "data": b["data"]}} for b in blocks]


DOING = {"start_level": "Looking at the game's own maps", "draw_level": "Drawing the map", "change_level": "Correcting the map",
         "look_closer": "Looking closer", "read_level": "Reading the map", "save_level": "Putting the map in the editor"}


class Chat:
    """one talk at a time, in a thread of its own; the page asks for what is new (since)"""

    def __init__(self, desk):
        self.desk, self.lock = desk, threading.Lock()
        self.clear()

    def clear(self):
        self.messages, self.said, self.busy, self.doing, self.stopping, self.spent = [], [], False, "", False, 0.0

    def say(self, who, words, **more):
        with self.lock:
            self.said.append({"n": len(self.said), "who": who, "text": words, **more})

    def since(self, n):
        with self.lock:
            return {"said": self.said[max(n, 0):], "count": len(self.said), "busy": self.busy, "doing": self.doing, "spent": round(self.spent, 4)}

    def send(self, words):
        key, model = saved().get("key"), about_key()["model"]
        if not key:
            raise Refused("Add your Claude API key first.")
        with self.lock:
            if self.busy:
                raise Refused("The AI is still working: wait for it, or stop it.")
            self.busy, self.stopping, self.doing = True, False, "Thinking"
        self.say("you", words or "Surprise me")
        words = words or "Surprise me: invent a map of your own."
        threading.Thread(target=self._run, args=(key, model, words), daemon=True).start()

    def stop(self):
        with self.lock:
            self.stopping = self.busy

    def _run(self, key, model, words):
        kept = len(self.messages)
        try:
            self._talk(key, model, words)
        except Refused as x:
            self.say("problem", str(x))
            del self.messages[kept:]             # a history the API takes again: as before this message
        except Exception as x:   # noqa: BLE001 - whatever it is, the page has to know
            self.say("problem", f"Something went wrong here: {type(x).__name__}: {x}")
            del self.messages[kept:]
        finally:
            with self.lock:
                self.busy, self.doing = False, ""

    def _talk(self, key, model, words):
        tools = [{k: t[k] for k in ("name", "description", "input_schema")} for t in tb_ai.TOOLS]
        self.messages.append({"role": "user", "content": words})
        for _ in range(ROUNDS):
            self.doing = "Thinking"
            r = ask(key, {"model": model, "max_tokens": 16000, "system": SYSTEM, "tools": tools, "messages": self.messages,
                          "cache_control": {"type": "ephemeral"}, "output_config": {"effort": "medium"},
                          "thinking": {"type": "adaptive", "display": "updates"}, "fallbacks": "default"})
            self.spent += cost(r.get("model", model), r.get("usage") or {})
            if self.stopping:
                raise Refused("Stopped. The maps drawn so far are above; ask again when you want.")
            why, content = r.get("stop_reason"), r.get("content") or []
            if why == "refusal":
                raise Refused("Claude would not answer this. Try to say it another way.")
            if why == "max_tokens":
                raise Refused("Claude's answer was too long and was cut. Try again, or ask for something simpler.")
            self.messages.append({"role": "assistant", "content": content})   # as it came: the API checks it
            for b in content:
                words = b.get("text") if b.get("type") == "text" else b.get("thinking") if b.get("type") == "thinking" else ""
                if words and words.strip():
                    self.say("ai" if b["type"] == "text" else "note", words.strip())
            calls = [b for b in content if b.get("type") == "tool_use"]
            if why != "tool_use" or not calls:
                return
            results = []
            for b in calls:
                self.doing = DOING.get(b["name"], "Working")
                if self.stopping:
                    raise Refused("Stopped. The maps drawn so far are above; ask again when you want.")
                got, failed = self.desk.call(b["name"], b.get("input"))
                results.append({"type": "tool_result", "tool_use_id": b["id"], "content": _content(got), "is_error": failed})
                self._show(b["name"], got, failed)
            self.messages.append({"role": "user", "content": results})
        raise Refused("That took more tries than allowed, so it stopped here. The maps drawn so far are above.")

    def _show(self, name, got, failed):
        if name in ("draw_level", "change_level") and not failed:
            code = got[0]["text"].split(":", 1)[0].split()[-1]
            i = tb_ai.info(code)
            self.say("map", i["name"], map=code, fine=not i["bad"])
        elif name == "save_level" and not failed:
            self.say("saved", "The map is in the editor.")
