#!/usr/bin/env python3
"""
package_release.py - the editor as the PC port's launcher downloads it: one zip per system with the editor (tools/,
web/, docs/, README, LICENSE) and a Python of its own with numpy (render_ground.py), so nothing is to be installed.

    python3 tools/package_release.py <version> [out_dir]     (default out_dir: dist/)

Writes teambuddies-editor-<version>-<system>.zip for macos-arm64, macos-x86_64, windows-x86_64, linux-x86_64 and
SHA256SUMS.txt. Python: python-build-standalone (github.com/astral-sh/python-build-standalone, install_only_stripped,
PSF licence); numpy (BSD) and Pillow (MIT-CMU): their cp312 wheels from PyPI, unpacked into that Python's
site-packages. Downloads go to
dist/cache/ and are checked against the SHA-256 their publishers list. Standard library only.
"""
import hashlib
import io
import json
import os
import sys
import tarfile
import urllib.request
import zipfile

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
PBS_TAG = "20261201"
PY = "3.12.16"
WHEELS = [("numpy", "2.1.3"), ("pillow", "11.0.0")]   # render_ground.py, tb_lod.py
SYSTEMS = {   # system: (python-build-standalone triple, numpy wheel platform tags, best first)
    "macos-arm64": ("aarch64-apple-darwin", ["macosx_14_0_arm64", "macosx_11_0_arm64"]),
    "macos-x86_64": ("x86_64-apple-darwin", ["macosx_10_13_x86_64", "macosx_14_0_x86_64"]),
    "windows-x86_64": ("x86_64-pc-windows-msvc", ["win_amd64"]),
    "linux-x86_64": ("x86_64-unknown-linux-gnu", ["manylinux_2_17_x86_64.manylinux2014_x86_64"]),
}
EDITOR = ["tools", "web", "docs", "README.md", "LICENSE"]


def fetch(url, cache, sha256=None):
    os.makedirs(cache, exist_ok=True)
    path = os.path.join(cache, url.rsplit("/", 1)[1].replace("%2B", "+"))
    if not os.path.exists(path):
        print("  downloading", url)
        req = urllib.request.Request(url, headers={"User-Agent": "teambuddies-editor-packager"})
        with urllib.request.urlopen(req) as r, open(path + ".part", "wb") as f:
            while True:
                b = r.read(1 << 20)
                if not b:
                    break
                f.write(b)
        os.replace(path + ".part", path)
    if sha256:
        h = hashlib.sha256(open(path, "rb").read()).hexdigest()
        if h != sha256:
            os.remove(path)
            sys.exit(f"{path}: SHA-256 {h}, expected {sha256}")
    return path


def pbs_sums(cache):
    url = f"https://github.com/astral-sh/python-build-standalone/releases/download/{PBS_TAG}/SHA256SUMS"
    sums = {}
    for line in open(fetch(url, cache)).read().splitlines():
        parts = line.split()
        if len(parts) == 2:
            sums[parts[1]] = parts[0]
    return sums


def wheel(project, version, tags, cache):
    meta = json.load(urllib.request.urlopen(f"https://pypi.org/pypi/{project}/{version}/json"))
    files = {f["filename"]: f for f in meta["urls"]}
    for tag in tags:
        name = f"{project}-{version}-cp312-cp312-{tag}.whl"
        if name in files:
            return fetch(files[name]["url"], cache, files[name]["digests"]["sha256"])
    sys.exit(f"no {project} {version} wheel for {tags}")


def add_tree(z, src, arc):
    for root, dirs, files in os.walk(src):
        dirs[:] = [d for d in dirs if d not in ("__pycache__", ".git")]
        for f in sorted(files):
            if f.endswith(".pyc"):
                continue
            p = os.path.join(root, f)
            z.write(p, os.path.join(arc, os.path.relpath(p, src)).replace(os.sep, "/"))


def package(version, system, out, cache, sums):
    triple, tags = SYSTEMS[system]
    pyname = f"cpython-{PY}+{PBS_TAG}-{triple}-install_only_stripped.tar.gz"
    py = fetch(f"https://github.com/astral-sh/python-build-standalone/releases/download/{PBS_TAG}/"
               f"{pyname.replace('+', '%2B')}", cache, sums.get(pyname))
    wheels = [wheel(p, v, tags, cache) for p, v in WHEELS]
    windows = system.startswith("windows")
    site = "python/Lib/site-packages/" if windows else "python/lib/python3.12/site-packages/"
    path = os.path.join(out, f"teambuddies-editor-{version}-{system}.zip")
    with zipfile.ZipFile(path, "w", zipfile.ZIP_DEFLATED, compresslevel=6) as z:
        for item in EDITOR:
            p = os.path.join(ROOT, item)
            if os.path.isdir(p):
                add_tree(z, p, "editor/" + item)
            elif os.path.exists(p):
                z.write(p, "editor/" + item)
        z.writestr("editor/VERSION", version + "\n")
        with tarfile.open(py) as t:   # python/... with its files' modes (the interpreter must stay executable)
            for m in t.getmembers():
                if not m.isfile() and not m.issym():
                    continue
                info = zipfile.ZipInfo(m.name, date_time=(2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                if m.issym():   # a link: its target as a small file the launcher makes a copy of the target from
                    info.external_attr = (0o120777 << 16)
                    z.writestr(info, m.linkname)
                    continue
                info.external_attr = ((m.mode | 0o100000) & 0o177777) << 16
                z.writestr(info, t.extractfile(m).read())
        for whl in wheels:
          with zipfile.ZipFile(whl) as w:
            for n in w.namelist():
                if n.endswith("/"):   # folders come with their files
                    continue
                info = zipfile.ZipInfo(site + n, date_time=(2026, 1, 1, 0, 0, 0))
                info.compress_type = zipfile.ZIP_DEFLATED
                info.external_attr = 0o100644 << 16
                z.writestr(info, w.read(n))
    print(f"  {path}: {os.path.getsize(path) // 1024} KB")
    return path


def main(argv):
    if len(argv) < 2:
        sys.exit(__doc__)
    version, out = argv[1], argv[2] if len(argv) > 2 else os.path.join(ROOT, "dist")
    cache = os.path.join(out, "cache")
    os.makedirs(out, exist_ok=True)
    sums = pbs_sums(cache)
    lines = []
    for system in SYSTEMS:
        print(system)
        p = package(version, system, out, cache, sums)
        lines.append(f"{hashlib.sha256(open(p, 'rb').read()).hexdigest()}  {os.path.basename(p)}")
    open(os.path.join(out, "SHA256SUMS.txt"), "w").write("\n".join(lines) + "\n")
    print("SHA256SUMS.txt written")


if __name__ == "__main__":
    main(sys.argv)
