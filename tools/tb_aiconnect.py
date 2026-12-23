"""Tells the AI apps on this computer where tb_mcp.py is: writes the settings file of the app the player picks, or gives
what to paste in another app's. Only the entry NAME is added or replaced; the file as it was is kept beside it
(.before-team-buddies). Where each app keeps its servers: docs/AI.md."""
import json
import os
import re
import shlex
import shutil
import subprocess
import sys

from tb_paths import DATA, PORT_MAPS, ROOT

NAME = "team-buddies"


def server():
    """how an app starts tb_mcp.py; the folders are arguments, as not every app passes an entry's env on"""
    args = [os.path.join(ROOT, "tools", "tb_mcp.py"), "--data", os.path.abspath(DATA)]
    if PORT_MAPS:
        args += ["--maps", os.path.abspath(PORT_MAPS)]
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


# --------------------------------------------------------------- the page --
def _has(app):
    """is this editor in the app's settings"""
    _, folders, file, _ = APPS[app]
    s = server()
    for f in folders():
        try:
            e = _read(os.path.join(f, file))[1].get(NAME)
        except (OSError, ValueError):
            continue
        if isinstance(e, dict) and e.get("command") == s["command"] and (e.get("args") or [""])[0] == s["args"][0]:
            return True
    return False


def state():
    """for the page: the apps, which are here and have this editor already, and what others need"""
    s = server()
    line = ["claude", "mcp", "add", "--scope", "user", NAME, "--", s["command"], *s["args"]]
    return {"apps": [{"id": a, "name": n, "here": bool(folders()), "connected": _has(a)} for a, (n, folders, _, _) in APPS.items()],
            "json": json.dumps({"mcpServers": {NAME: s}}, indent=2),
            "line": subprocess.list2cmdline(line) if os.name == "nt" else shlex.join(line)}


def connect(app="claude"):
    """adds the entry to the app's settings; ValueError says why not"""
    if app not in APPS:
        raise ValueError("not an app this editor knows")
    name, folders, file, more = APPS[app]
    places = folders()
    if not places:
        raise ValueError(f"{name} was not found on this computer. Install it, open it once, then try again.")
    entry = {**server(), **more}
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
