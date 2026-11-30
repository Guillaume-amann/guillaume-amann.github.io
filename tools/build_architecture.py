#!/usr/bin/env python3
"""Scan the AlgoTrading source tree and write assets/data/architecture.json.

The Programming page (algo.html) draws that file as an interactive module map,
so the picture follows the code instead of being a PNG drawn by hand.

    python3 tools/build_architecture.py                  # scans ./AlgoTrading
    python3 tools/build_architecture.py path/to/tree     # or any other tree

What it detects (nothing is hand-drawn):
  modules   top-level folders, each laid out as src/core + src/app (+ bin); a
            nested repo (own .git) with src/<x>/ + tests/ (Quantum) is split
            into Quantum/core, Quantum/app, Quantum/tests
  language  from file extensions, size in lines of code
  edges     C++ #include "..."  ·  Python import / from ... import  ·
            shell scripts that run another module  ·  source files that read
            a CSV living in a data folder, or a data path into another module
  externals yfinance, SciPy, SQLAlchemy, Eigen, MPI ... (see tools/architecture.json)

tools/architecture.json holds the human parts: labels, one-line descriptions,
which third-party libraries deserve a node. Modules it does not mention still
appear, just without a description. Standard library only; Python 3.9+.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import re
import subprocess
import sys
from pathlib import Path

SITE = Path(__file__).resolve().parent.parent
CONFIG = Path(__file__).with_name("architecture.json")
OUT = SITE / "assets" / "data" / "architecture.json"

SKIP_DIRS = {
    ".git", ".github", ".vscode", "__pycache__", "_build", "build", "bin", "docu", "docs",
    "cache", "results", "tmp_tx", "node_modules", ".ipynb_checkpoints", "strategy_out",
}
LANG = {
    ".h": "C++", ".hpp": "C++", ".cpp": "C++", ".cc": "C++",
    ".py": "Python", ".ipynb": "Notebook",
    ".ml": "OCaml", ".mli": "OCaml",
    ".sh": "Bash", ".plist": "launchd",
}
DATA_EXT = {".csv", ".json", ".db", ".parquet"}
TEXT_EXT = {".h", ".hpp", ".cpp", ".cc", ".py", ".ml", ".mli", ".sh", ".plist"}
EDGE_RANK = {"include": 3, "import": 3, "run": 2, "data": 1}  # when two kinds link the same pair


# --------------------------------------------------------------------------- helpers
def git(path: Path, *args: str) -> str:
    try:
        return subprocess.run(["git", "-C", str(path), *args], capture_output=True, text=True,
                              check=True, timeout=20).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def repo_info(path: Path) -> dict | None:
    """Public GitHub URL + commit of the repo rooted at `path`, if it is one."""
    if not (path / ".git").exists():
        return None
    url = git(path, "remote", "get-url", "origin")
    url = re.sub(r"^git@github\.com:", "https://github.com/", url)
    url = re.sub(r"^https://[^@/]+@github\.com/", "https://github.com/", url)  # drop any token
    url = re.sub(r"\.git$", "", url)
    return {"name": path.name, "url": url if url.startswith("https://github.com/") else "",
            "commit": git(path, "rev-parse", "HEAD")}


def read(path: Path) -> str:
    try:
        return path.read_text(encoding="utf-8", errors="ignore")
    except OSError:
        return ""


def loc(path: Path) -> int:
    if path.suffix == ".ipynb":
        try:
            nb = json.loads(read(path))
            return sum(len(c.get("source", [])) for c in nb.get("cells", []) if c.get("cell_type") == "code")
        except ValueError:
            return 0
    return sum(1 for line in read(path).splitlines() if line.strip())


def walk(folder: Path):
    """Files under `folder`, skipping build output, caches and nested repos' git data."""
    for p in sorted(folder.iterdir()):
        if p.name.startswith(".") and p.name != ".":
            continue
        if p.is_dir():
            if p.name in SKIP_DIRS:
                continue
            yield from walk(p)
        elif p.is_file():
            yield p


# --------------------------------------------------------------------------- modules
class Module:
    def __init__(self, mid: str, folder: Path, group: str, root: Path):
        self.id, self.folder, self.group, self.root = mid, folder, group, root
        self.files: list[Path] = []
        self.data: list[Path] = []

    def scan(self, only: Path | None = None):
        for f in walk(only or self.folder):
            if f.suffix in LANG:
                self.files.append(f)
            elif f.suffix in DATA_EXT:
                self.data.append(f)


def discover(root: Path) -> list[Module]:
    mods: list[Module] = []
    loose = Module("(loose scripts)", root, "", root)
    for entry in sorted(root.iterdir()):
        if entry.name.startswith(".") or entry.name in SKIP_DIRS:
            continue
        if entry.is_file():
            if entry.suffix in LANG and entry.name != "__init__.py":   # the package marker isn't a script
                loose.files.append(entry)
            continue
        # Every module uses src/core + src/app, so only a nested repo (Quantum) is split into
        # one node per part; ordinary modules (Instruments, Models...) stay a single node.
        subs = [d for d in sorted((entry / "src").iterdir()) if d.is_dir() and d.name not in SKIP_DIRS] \
            if (entry / "src").is_dir() and (entry / ".git").exists() else []
        if subs:
            # a nested repo laid out as src/<part>/ + tests/  ->  one module per part
            for d in subs:
                m = Module(f"{entry.name}/{d.name}", entry, entry.name, root)
                m.scan(d)
                if m.files:
                    mods.append(m)
            if (entry / "tests").is_dir():
                m = Module(f"{entry.name}/tests", entry, entry.name, root)
                m.scan(entry / "tests")
                if m.files:
                    mods.append(m)
            continue
        m = Module(entry.name, entry, "", root)
        m.scan()
        if m.files or m.data:
            mods.append(m)
    if loose.files:
        mods.append(loose)
    return mods


# --------------------------------------------------------------------------- edges
INCLUDE = re.compile(r'^\s*#\s*include\s*([<"])([^>"]+)[>"]', re.M)
PY_IMPORT = re.compile(r"^\s*(?:from\s+([\w.]+)\s+import|import\s+([\w.]+(?:\s*,\s*[\w.]+)*))", re.M)
# every folder name in a path to a data file, e.g. "Database" and "cache" in "Database/cache/Universe.csv"
DATA_PATH_DIR = re.compile(r"(?<![\w.-])([A-Za-z_][\w-]*)/(?=[\w./-]*\.(?:csv|json|parquet|db)\b)")
SH_RUN = re.compile(r"(?:^|[\s(;&|`'\"])(?:\./|/[\w./-]*/)?([\w.-]+(?:/[\w.-]+)*)")


def build_edges(mods: list[Module], cfg: dict):
    by_file: dict[Path, Module] = {f: m for m in mods for f in m.files}
    by_name: dict[str, list[Module]] = {}
    for m in mods:
        for f in m.files:
            by_name.setdefault(f.name, []).append(m)
    data_name: dict[str, Module] = {}
    for m in mods:
        for d in m.data:
            data_name.setdefault(d.name, m)
    ids = {m.id: m for m in mods}
    top = {m.id.split("/")[0]: m for m in mods if "/" not in m.id}  # for `scripts.<Module>` imports
    externals = cfg.get("externals", {})
    ext_used: dict[str, set[str]] = {}
    edges: dict[tuple[str, str], str] = {}

    def link(a: str, b: str, kind: str):
        if a == b:
            return
        old = edges.get((a, b))
        if old is None or EDGE_RANK[kind] > EDGE_RANK[old]:
            edges[(a, b)] = kind

    def use_external(src: Module, key: str):
        label = externals.get(key)
        if label:
            ext_used.setdefault(label, set()).add(src.id)
            link(src.id, f"ext:{label}", "import")

    for m in mods:
        for f in m.files:
            text = read(f) if f.suffix in TEXT_EXT else ""
            if f.suffix in {".h", ".hpp", ".cpp", ".cc"}:
                for kind, target in INCLUDE.findall(text):
                    if kind == "<":
                        use_external(m, target.split("/")[0])
                        use_external(m, target.removesuffix(".h"))
                        continue
                    base = Path(target).name
                    cand = (f.parent / target).resolve()
                    hit = by_file.get(cand)
                    if hit is None:  # include relative to the repo root, e.g. "src/core/Gate.h"
                        for r in (m.folder, m.root):
                            hit = by_file.get((r / target).resolve())
                            if hit:
                                break
                    if hit is None and len(by_name.get(base, [])) == 1:
                        hit = by_name[base][0]
                    if hit:
                        link(m.id, hit.id, "include")
            elif f.suffix == ".py":
                for frm, imp in PY_IMPORT.findall(text):
                    for name in ([frm] if frm else [n.strip() for n in imp.split(",")]):
                        parts = name.split(".")
                        hit = next((top[p] for p in parts if p in top), None)
                        if hit:
                            link(m.id, hit.id, "import")
                        else:
                            use_external(m, parts[0])
            elif f.suffix == ".sh":
                for word in SH_RUN.findall(text):
                    head = word.split("/")[0]
                    if head in top and top[head] is not m:
                        link(m.id, top[head].id, "run")
            # reading or writing a CSV that lives in a data folder
            if f.suffix in {".py", ".cpp", ".cc", ".h", ".hpp", ".sh", ".ml"}:
                for name in set(re.findall(r"[\w.-]+\.csv", text)):
                    owner = data_name.get(name)
                    if owner and owner is not m:
                        link(m.id, owner.id, "data")
                # ... or a data path into another module's folder, even if the file is generated
                # (git-ignored, so absent from a fresh checkout), e.g. "Database/cache/Universe.csv"
                for folder in set(DATA_PATH_DIR.findall(text)):
                    owner = top.get(folder)
                    if owner and owner is not m:
                        link(m.id, owner.id, "data")
    return edges, ext_used, ids


# --------------------------------------------------------------------------- main
def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("root", nargs="?", default=str(SITE / "AlgoTrading"), help="source tree to scan")
    ap.add_argument("-o", "--out", default=str(OUT))
    args = ap.parse_args()
    root = Path(args.root).resolve()
    if not root.is_dir():
        sys.exit(f"error: {root} is not a folder")

    cfg = json.loads(read(CONFIG) or "{}")
    mods = discover(root)
    if not mods:
        sys.exit(f"error: no modules found under {root}")
    edges, ext_used, _ = build_edges(mods, cfg)

    repos = []
    for p in [root, *sorted(d for d in root.iterdir() if d.is_dir() and (d / ".git").exists())]:
        info = repo_info(p)
        if info:
            repos.append(info)

    def repo_for(path: Path):
        best = None
        for r in repos:
            rp = root if r["name"] == root.name else root / r["name"]
            if (path == rp or rp in path.parents) and (best is None or len(str(rp)) > len(str(best[1]))):
                best = (r, rp)
        return best

    meta = cfg.get("modules", {})
    nodes = []
    for m in mods:
        langs: dict[str, int] = {}
        total = 0
        for f in m.files:
            n = loc(f)
            langs[LANG[f.suffix]] = langs.get(LANG[f.suffix], 0) + n
            total += n
        ordered = [k for k, _ in sorted(langs.items(), key=lambda kv: -kv[1])]
        kind = "module" if m.files else "data"
        info = meta.get(m.id, {})
        url = ""
        found = repo_for(m.files[0] if m.files else (m.data[0] if m.data else m.folder))
        if found and found[0]["url"] and found[0]["commit"]:
            rel = m.folder.relative_to(found[1]).as_posix() if m.folder != found[1] else ""
            if "/" in m.id and m.group:  # Quantum/core -> src/core, Quantum/tests -> tests
                part = m.id.split("/", 1)[1]
                rel = "tests" if part == "tests" else f"src/{part}"
            url = f"{found[0]['url']}/tree/{found[0]['commit']}" + (f"/{rel}" if rel else "")
        biggest = sorted(m.files, key=lambda f: -loc(f))[:8]
        nodes.append({
            "id": m.id, "label": info.get("label", m.id.split("/")[-1]), "group": m.group,
            "kind": kind, "langs": ordered, "files": len(m.files) or len(m.data),
            "loc": total, "desc": info.get("desc", ""), "url": url,
            "members": [f.relative_to(m.folder if m.files else m.folder).as_posix() for f in
                        (biggest or m.data[:8])],
        })
    for label, users in sorted(ext_used.items()):
        nodes.append({"id": f"ext:{label}", "label": label, "group": "", "kind": "external", "langs": [],
                      "files": 0, "loc": 0, "desc": cfg.get("external_desc", {}).get(label, ""),
                      "url": "", "members": []})

    ids = {n["id"] for n in nodes}
    out = {
        "generated": dt.datetime.now(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "sources": [{"name": r["name"], "url": r["url"], "commit": r["commit"][:7]} for r in repos],
        "nodes": nodes,
        "edges": [{"from": a, "to": b, "kind": k} for (a, b), k in sorted(edges.items()) if a in ids and b in ids],
    }
    Path(args.out).parent.mkdir(parents=True, exist_ok=True)
    new = json.dumps(out, indent=2, ensure_ascii=False) + "\n"

    # Keep the old file (and its timestamp) when only the timestamp would change,
    # so the scheduled CI run does not create an empty commit every day.
    old = read(Path(args.out))
    strip = lambda s: re.sub(r'"generated": "[^"]*"', "", s)
    if old and strip(old) == strip(new):
        print(f"unchanged: {len(nodes)} nodes, {len(out['edges'])} edges")
        return 0
    Path(args.out).write_text(new, encoding="utf-8")
    print(f"wrote {args.out}: {len(nodes)} nodes, {len(out['edges'])} edges")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
