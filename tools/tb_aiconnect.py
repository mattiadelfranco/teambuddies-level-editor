"""Tells the AI apps on this computer where tb_mcp.py is: writes Claude's own settings file, or gives what to paste in
another app's. Only the entry NAME is added or replaced; the file as it was is kept beside it (.before-team-buddies)."""
import json
import os
import shlex
import shutil
import subprocess
import sys

from tb_paths import DATA, PORT_MAPS, ROOT

NAME = "team-buddies"


def server():
    env = {"TB_EDITOR_DATA": os.path.abspath(DATA)}
    if PORT_MAPS:
        env["TB_PORT_MAPS"] = os.path.abspath(PORT_MAPS)
    return {"command": os.path.abspath(sys.executable), "args": [os.path.join(ROOT, "tools", "tb_mcp.py")], "env": env}


def claude_folders():
    """where the Claude app keeps its settings, when it is on this computer"""
    home = os.path.expanduser("~")
    if sys.platform == "darwin":
        places = [os.path.join(home, "Library", "Application Support", "Claude")]
    elif os.name == "nt":
        places = [os.path.join(os.environ.get("APPDATA", ""), "Claude")] if os.environ.get("APPDATA") else []
        store = os.path.join(os.environ.get("LOCALAPPDATA", ""), "Packages")     # the app from the Store has its own copy
        if os.environ.get("LOCALAPPDATA") and os.path.isdir(store):
            places += [os.path.join(store, d, "LocalCache", "Roaming", "Claude") for d in os.listdir(store) if d.startswith("Claude_")]
    else:
        places = [os.path.join(os.environ.get("XDG_CONFIG_HOME") or os.path.join(home, ".config"), "Claude")]
    return [p for p in places if os.path.isdir(p)]


def _settings(folder):
    path = os.path.join(folder, "claude_desktop_config.json")
    if not os.path.exists(path):
        return path, {}
    with open(path, encoding="utf-8-sig") as f:
        words = f.read()
    d = json.loads(words) if words.strip() else {}
    if not isinstance(d, dict) or not isinstance(d.get("mcpServers", {}), dict):
        raise ValueError("not what Claude writes")
    return path, d


def state():
    """for the page: is Claude here, is it connected to this editor, what other apps need"""
    s = server()
    folders, on = claude_folders(), False
    for f in folders:
        try:
            on = on or _settings(f)[1].get("mcpServers", {}).get(NAME) == s
        except (OSError, ValueError):
            pass
    line = ["claude", "mcp", "add", "--scope", "user", NAME] + [w for k, v in s["env"].items() for w in ("--env", f"{k}={v}")] + ["--", s["command"], *s["args"]]
    return {"claude": bool(folders), "connected": on, "json": json.dumps({"mcpServers": {NAME: s}}, indent=2),
            "line": subprocess.list2cmdline(line) if os.name == "nt" else shlex.join(line)}


def connect():
    """adds the entry to Claude's settings; ValueError says why not"""
    folders = claude_folders()
    if not folders:
        raise ValueError("The Claude app was not found on this computer. Install it from claude.com/download, open it once, then try again.")
    for f in folders:
        try:
            path, d = _settings(f)
        except (OSError, ValueError):
            raise ValueError("Claude's settings file can't be read, so it was left as it is. Use the text for other apps below.") from None
        d.setdefault("mcpServers", {})[NAME] = server()
        if os.path.exists(path):
            shutil.copy2(path, path + ".before-team-buddies")
        with open(path + ".new", "w", encoding="utf-8") as o:
            json.dump(d, o, indent=2, ensure_ascii=False)
        os.replace(path + ".new", path)
