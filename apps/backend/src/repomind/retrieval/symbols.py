"""Static, bounded call projection. Never resolve an arbitrary receiver by name alone."""

import re
from collections import Counter

from psycopg.types.json import Jsonb
from sqlalchemy import text

from repomind.parsing.runner import parse_batch


def project(files, resolve):
    paths = set(files)
    definitions = {p: Counter(s["name"] for s in a["symbols"]) for p, a in files.items()}
    edges = []
    missed = 0
    for path, analysis in files.items():
        imports = {}
        for item in analysis["imports"]:
            stmt = item["text"]
            target = resolve(path, stmt, paths)
            if not target:
                continue
            names = re.search(r"\{([^}]+)\}", stmt) or re.match(r"from\s+\S+\s+import\s+(.+)", stmt)
            if names:
                for name in names[1].strip("() ").split(","):
                    pair = name.strip().split(" as ")
                    imports.setdefault(pair[-1], set()).add((target, pair[0]))
        for call in analysis["calls"]:
            caller, name = call["caller"], call["callee"]
            parent = caller.rpartition(".")[0]
            choices = set()
            if name.startswith(("self.", "this.")) and parent:
                choices.add((path, parent + "." + name.split(".", 1)[1]))
            elif name.isidentifier():
                choices.update(imports.get(name, ()))
                choices.add((path, name))
                if parent:
                    choices.add((path, parent + "." + name))
            found = [x for x in choices if definitions[x[0]][x[1]] == 1]
            if len(found) != 1 or definitions[path][caller] != 1:
                missed += 1
                continue
            dest, symbol = found[0]
            edges.append([path, caller, dest, symbol, call["line"]])
            if len(edges) > 100000:
                raise ValueError("Graph limit reached")
    return {"edges": edges, "unresolved": missed}


def load_graph(db, job, resolve):
    args = {"job": job}
    cached = db.scalar(text("SELECT graph FROM symbol_graph WHERE run_id=:job"), args)
    if cached is not None:
        return cached
    rows = db.execute(
        text("""SELECT path,language,source,analysis FROM public_sources
       WHERE run_id=:job AND analysis->>'status'='parsed' ORDER BY path"""),
        args,
    ).all()
    files = {r.path: r.analysis for r in rows if "calls" in r.analysis}
    old = [r for r in rows if "calls" not in r.analysis]
    for i in range(0, len(old), 32):
        batch = old[i : i + 32]
        results = parse_batch([(r.language, r.source) for r in batch])
        files.update({r.path: a for r, a in zip(batch, results, strict=True)})
    graph = project(files, resolve)
    db.execute(
        text("INSERT INTO symbol_graph VALUES (:job,:data) ON CONFLICT DO NOTHING"),
        {**args, "data": Jsonb(graph)},
    )
    return graph


def trace(edges, path, symbol):
    found = []
    for inbound in [True, False]:
        visited = {(path, symbol)}
        frontier = set(visited)
        for hop in [1, 2]:
            following = set()
            for edge in edges:
                source, target = tuple(edge[:2]), tuple(edge[2:4])
                left, right = (target, source) if inbound else (source, target)
                if left in frontier and right not in visited:
                    found.append((edge, hop, "in" if inbound else "out"))
                    following.add(right)
                    visited.add(right)
                    if len(following) == 5:
                        break
            frontier = following
    return found


def evidence(db, job, seed, repo, resolve):
    import hashlib
    from urllib.parse import quote

    graph = load_graph(db, job, resolve)
    matches = trace(graph["edges"], seed["path"], seed["symbol"])
    if not matches:
        return []
    rows = {
        row.path: row
        for row in db.execute(
            text("""SELECT id,path,source,digest FROM public_sources
        WHERE run_id=:job AND path=ANY(:paths)"""),
            {"job": job, "paths": [e[0] for e, _, _ in matches]},
        )
    }
    refs = []
    for (path, caller, dest, name, line), hop, direction in matches:
        row = rows[path]
        refs.append(
            {
                "file": row.id,
                "path": path,
                "symbol": caller,
                "target": dest + " · " + name,
                "hops": hop,
                "direction": direction,
                "relation": "calls",
                "start": line,
                "end": line,
                "sha": seed["sha"],
                "digest": row.digest,
                "snippet": row.source.split("\n")[line - 1][:320],
                "evidenceId": hashlib.sha256(
                    f"{job}:{path}:{line}:{caller}:{dest}:{name}".encode()
                ).hexdigest(),
                "url": f"https://github.com/{repo}/blob/{seed['sha']}/{quote(path)}#L{line}",
            }
        )
    return refs
