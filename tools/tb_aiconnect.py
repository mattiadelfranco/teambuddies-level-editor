"""Tells the AI apps on this computer where tb_mcp.py is: writes the settings file of the app the player picks, or gives
what to paste in another app's. Only the entry NAME is added or replaced; the file as it was is kept beside it
(.before-team-buddies). Where each app keeps its servers: docs/AI.md.

An app has one such entry, and there may be more than one editor on the computer: state() says which one it has. And an
app takes up a new entry, or an updated editor, only when it is opened again: tb_mcp.py leaves a mark when an app starts it."""
import contextlib
import json
import os
import re
import shlex
import shutil
import subprocess
import sys

from tb_paths import DATA, PORT_MAPS, ROOT, game_name, version

NAME = "team-buddies"
OPENED = os.path.join(DATA, "ai-apps")       # <app>.json: the version of this editor that the app started last


def server(app=""):
    """how an app starts tb_mcp.py; the folders are arguments, as not every app passes an entry's env on"""
    args = [os.path.join(ROOT, "tools", "tb_mcp.py"), "--data", os.path.abspath(DATA)]
    if PORT_MAPS:
        args += ["--maps", os.path.abspath(PORT_MAPS)]
    if app:
        args += ["--app", app]
    return {"command": os.path.abspath(sys.executable), "args": args}


def _home(*parts, env=""):
    """a folder of an app's in the user's own, as a list: empty when the app has never been here"""
    p = (env and os.environ.get(env)) or os.path.join(os.path.expanduser("~"), *parts)
    return [p] if os.path.isdir(p) else []


def claude_folders():
    """where the Claude app keeps its settings, when it is on this computer"""
    if sys.platform == "darwin":
        return _home("Library", "Application Support", "Claude")
    if os.name != "nt":
        return [p for p in [os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(os.path.expanduser("~"), ".config"), "Claude")] if os.path.isdir(p)]
    places = [os.path.join(os.environ["APPDATA"], "Claude")] if os.environ.get("APPDATA") else []
    store = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Packages")     # the app from the Store has its own copy
    if os.environ.get("LOCALAPPDATA") and os.path.isdir(store):
        places += [os.path.join(store, d, "LocalCache", "Roaming", "Claude") for d in os.listdir(store) if d.startswith("Claude_")]
    return [p for p in places if os.path.isdir(p)]


# id: name, its settings folders, the file in them, what its entry has besides server()
APPS = {
    "claude": ("Claude", lambda: claude_folders(), "claude_desktop_config.json", {}),
    "chatgpt": ("ChatGPT", lambda: _home(".codex", env="CODEX_HOME"), "config.toml", {"startup_timeout_sec": 60, "tool_timeout_sec": 180}),
    "grok": ("Grok Build", lambda: _home(".cursor"), "mcp.json", {"type": "stdio"}),
    "antigravity": ("Antigravity", lambda: _home(".gemini"), os.path.join("config", "mcp_config.json"), {}),
    "copilot": ("GitHub Copilot", lambda: _home(".copilot", env="COPILOT_HOME"), "mcp-config.json", {"type": "local", "tools": ["*"]}),
    "lmstudio": ("LM Studio", lambda: _home(".lmstudio"), "mcp.json", {}),
}
CODE = "code"        # Claude Code: the player runs a line there


# ---------------------------------------------------------- an app's file --
def _toml(words):
    try:
        import tomllib
    except ImportError:      # Python before 3.11
        raise ValueError("no TOML here") from None
    return tomllib.loads(words)


def _read(path):
    """(its words, its servers, all of it); ValueError when it is not what the app writes"""
    words = ""
    if os.path.exists(path):
        with open(path, encoding="utf-8-sig", newline="") as f:
            words = f.read()
    d = _toml(words) if path.endswith(".toml") else json.loads(words) if words.strip() else {}
    servers = d.get("mcp_servers" if path.endswith(".toml") else "mcpServers", {}) if isinstance(d, dict) else None
    if not isinstance(servers, dict):
        raise ValueError("not what the app writes")
    return words, servers, d


def _with_toml(words, entry):
    """a config.toml with the entry in place of the one it had; everything else stays as it is written"""
    out, ours = [], False
    for line in words.splitlines(keepends=True):
        if re.match(r"\s*\[", line):
            ours = bool(re.match(rf'\s*\[\s*mcp_servers\s*\.\s*"?{NAME}"?\s*[.\]]', line))
        if not ours:
            out.append(line)
    text = "".join(out).rstrip("\r\n")
    new = (text + "\n\n" if text else "") + f"[mcp_servers.{NAME}]\n" + "".join(f"{k} = {json.dumps(v, ensure_ascii=False)}\n" for k, v in entry.items())
    was, now = _toml(words), _toml(new)
    was.setdefault("mcp_servers", {})[NAME] = entry
    if was != now:
        raise ValueError("written in a way this can't change")
    return new


def _write(path, words):
    path = os.path.realpath(path)            # a link to it stays a link
    os.makedirs(os.path.dirname(path), exist_ok=True)
    new = path + ".new"
    fd = os.open(new, os.O_WRONLY | os.O_CREAT | os.O_TRUNC, 0o600)       # it can hold other servers' keys
    with os.fdopen(fd, "w", encoding="utf-8", newline="") as o:
        o.write(words)
    if os.path.exists(path):
        shutil.copy2(path, path + ".before-team-buddies")
        shutil.copymode(path, new)
    os.replace(new, path)


# ------------------------------------------------- which editor an app has --
def opened(app):
    """tb_mcp.py: the app has started this editor"""
    if app not in APPS and app != CODE:
        return
    try:
        os.makedirs(OPENED, exist_ok=True)
        path = os.path.join(OPENED, app + ".json")
        with open(f"{path}.{os.getpid()}", "w", encoding="utf-8") as f:       # an app may start it twice at once
            json.dump({"version": version()}, f)
        os.replace(f.name, path)
    except OSError:
        pass                                 # the page then goes on asking to open the app again


def _was_opened(app):
    try:
        with open(os.path.join(OPENED, app + ".json"), encoding="utf-8") as f:
            return json.load(f).get("version") == version()
    except (OSError, ValueError, AttributeError):
        return False


def _entry(path):
    """the app's entry for an editor, None when it has none"""
    try:
        e = _read(path)[1].get(NAME)
    except (OSError, ValueError):
        return None
    return e if isinstance(e, dict) else None


def _split(entry):
    """an entry's command with its arguments, and the app it was written for ("" by hand, or by an editor before 0.5)"""
    args = entry.get("args")
    args = [str(a) for a in args] if isinstance(args, list) else []
    app = ""
    if "--app" in args[:-1]:
        at = args.index("--app")
        app = args[at + 1]
        del args[at:at + 2]
    return [str(entry.get("command", "")), *args], app


def _other(words):
    """what the page says of an entry that is not this editor as it runs now"""
    script = words[1] if len(words) > 1 else ""
    root = os.path.dirname(os.path.dirname(script))
    maps = words[words.index("--maps") + 1] if "--maps" in words[:-1] else ""
    return {"version": version(root) if script else "", "game": game_name(root, maps), "same": os.path.normcase(root) == os.path.normcase(ROOT)}


def _has(paths, app):
    """of an app with its settings in paths: connected, to this editor; other, the editor it has in place of this one;
    opened, whether it was opened since (None: its entry does not say which app it is, so nobody can know)"""
    s = server()
    found = [_split(e) for e in map(_entry, paths) if e]
    others = [words for words, _ in found if words != [s["command"], *s["args"]]]
    if not found or others:
        return {"connected": False, "other": _other(others[0]) if others else None, "opened": None}
    return {"connected": True, "other": None, "opened": _was_opened(app) if all(name == app for _, name in found) else None}


# --------------------------------------------------------------- the page --
def _of_code():
    """Claude Code's own file, which only its command writes"""
    return os.path.join(os.environ.get("CLAUDE_CONFIG_DIR") or os.path.expanduser("~"), ".claude.json")


def state():
    """for the page: this editor, the apps, which are here and which editor they have, and what others need"""
    s = server(CODE)
    code = _has([_of_code()], CODE)
    lines = [["claude", "mcp", "add", "--scope", "user", NAME, "--", s["command"], *s["args"]]]
    if code["other"]:                        # it adds none where there is one of that name
        lines.insert(0, ["claude", "mcp", "remove", "--scope", "user", NAME])
    return {"version": version(), "game": game_name(ROOT, PORT_MAPS),
            "apps": [{"id": a, "name": n, "here": bool(folders()), **_has([os.path.join(f, file) for f in folders()], a)}
                     for a, (n, folders, file, _) in APPS.items()],
            "code": code, "json": json.dumps({"mcpServers": {NAME: server()}}, indent=2),
            "line": "\n".join(subprocess.list2cmdline(w) if os.name == "nt" else shlex.join(w) for w in lines)}


def connect(app="claude"):
    """adds the entry to the app's settings; ValueError says why not"""
    if app not in APPS:
        raise ValueError("not an app this editor knows")
    name, folders, file, more = APPS[app]
    places = folders()
    if not places:
        raise ValueError(f"{name} was not found on this computer. Install it, open it once, then try again.")
    entry = {**server(app), **more}
    if not _has([os.path.join(f, file) for f in places], app)["connected"]:
        with contextlib.suppress(OSError):   # what it had open is not this editor
            os.remove(os.path.join(OPENED, app + ".json"))
    for f in places:
        path = os.path.join(f, file)
        try:
            words, _, d = _read(path)
            if path.endswith(".toml"):
                words = _with_toml(words, entry)
            else:
                d.setdefault("mcpServers", {})[NAME] = entry
                words = json.dumps(d, indent=2, ensure_ascii=False) + "\n"
        except (OSError, ValueError):
            raise ValueError(f"{name}'s settings file can't be read, so it was left as it is. Pick Other app and add the text yourself.") from None
        _write(path, words)
