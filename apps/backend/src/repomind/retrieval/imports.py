"""Resolve imports solely against the selected revision. Never load repository code."""

import ast
import json
import posixpath as pp
import re
import sys
import tomllib

from sqlalchemy import text


def ancestors(path):
    directory = pp.dirname(path)
    while directory:
        yield directory
        directory = pp.dirname(directory)
    yield ""


def config(db, job):
    return dict(
        db.execute(
            text("""SELECT path,source FROM public_sources
        WHERE run_id=:job AND octet_length(source)<=262144
        AND (path ~ '(^|/)(tsconfig.json|jsconfig.json|package.json|pyproject.toml)$')"""),
            {"job": job},
        ).all()
    )


class Imports:
    def __init__(self, paths, configs=None):
        self.paths = paths
        self.aliases = {}
        self.packages = {}
        for path, source in (configs or {}).items():
            root = pp.dirname(path)
            try:
                if path.endswith("pyproject.toml"):
                    doc = tomllib.loads(source)
                    deps = list(doc.get("project", {}).get("dependencies", []))
                    for group in doc.get("dependency-groups", {}).values():
                        if isinstance(group, list):
                            deps.extend(group)
                    self.packages[root, "py"] = {
                        m[0].lower().replace("-", "_")
                        for d in deps
                        if isinstance(d, str) and (m := re.match(r"[\w-]+", d))
                    }
                else:
                    doc = json.loads(source)
                    if path.endswith("package.json"):
                        self.packages[root, "js"] = {
                            name
                            for section in (
                                "dependencies",
                                "devDependencies",
                                "peerDependencies",
                                "optionalDependencies",
                            )
                            if isinstance(doc.get(section), dict)
                            for name in doc[section]
                        }
                    else:
                        opts = doc.get("compilerOptions", {})
                        base = pp.join(root, opts.get("baseUrl", "."))
                        self.aliases[root] = [
                            (key, pp.join(base, dest))
                            for key, values in opts.get("paths", {}).items()
                            if isinstance(values, list)
                            for dest in values
                            if isinstance(dest, str) and key.count("*") <= 1
                        ]
            except (ValueError, TypeError, AttributeError, RecursionError):
                continue

    def python(self, path, node):
        level = getattr(node, "level", 0)
        module = node.module or ""
        stem = module.replace(".", "/")
        root = module.split(".")[0]
        dirs = list(ancestors(path))
        if level:
            if level > len(dirs):
                return set(), "unresolved"
            bases = [dirs[level - 1]]
        else:
            bases = ["", *(pp.join(d, "src") for d in dirs)]
            if (
                "." not in module
                and root not in sys.stdlib_module_names
                and not any(root in self.packages.get((d, "py"), ()) for d in dirs)
            ):
                bases.append(dirs[0])

        def candidates(mod):
            return {
                file
                for base in bases
                for file in (
                    pp.join(base, mod + ".py"),
                    pp.join(base, mod, "__init__.py"),
                    pp.join(base, mod + ".pyi"),
                )
                if file in self.paths
            }

        found = candidates(stem) if stem else set()
        if len(found) > 1:
            return set(), "unresolved"
        if not found or next(iter(found)).endswith("/__init__.py"):
            for item in node.names:
                sub = candidates(pp.join(stem, item.name))
                if len(sub) == 1:
                    found.update(sub)
        if found:
            return found, "resolved"
        if not level:
            if root in sys.stdlib_module_names:
                return set(), "standard"
            if any(root in self.packages.get((d, "py"), ()) for d in dirs):
                return set(), "external"
        return set(), "unresolved"

    def javascript(self, path, spec):
        dirs = list(ancestors(path))
        roots = []
        if spec.startswith("."):
            roots = [pp.join(dirs[0], spec)]
        else:
            aliases = next((self.aliases[d] for d in dirs if d in self.aliases), [])
            for key, dest in aliases:
                prefix, star, suffix = key.partition("*")
                if key == spec or (star and spec.startswith(prefix) and spec.endswith(suffix)):
                    roots.append(dest.replace("*", spec[len(prefix) : len(spec) - len(suffix)]))
            if not roots:
                package = "/".join(spec.split("/")[: 2 if spec.startswith("@") else 1])
                if spec.startswith("node:") or any(
                    package in self.packages.get((d, "js"), ()) for d in dirs
                ):
                    return set(), "external"
        for raw in roots:
            stem = pp.normpath(raw)
            if stem in self.paths:
                return {stem}, "resolved"
            stem = stem.removesuffix(".js")
            for prefix in (stem, stem + "/index"):
                found = {
                    prefix + ext
                    for ext in (".ts", ".tsx", ".js", ".jsx", ".mjs", ".cjs", ".mts", ".cts")
                    if prefix + ext in self.paths
                }
                if found:
                    return (found, "resolved") if len(found) == 1 else (set(), "unresolved")
        return set(), "unresolved"

    def identify(self, path, statement):
        if path.endswith((".py", ".pyi")):
            try:
                node = ast.parse(statement.strip()).body[0]
            except (SyntaxError, IndexError, ValueError, RecursionError):
                return set(), "unresolved"
            if isinstance(node, ast.ImportFrom):
                return self.python(path, node)
            if isinstance(node, ast.Import):
                results = [
                    self.python(path, ast.ImportFrom(module=n.name, level=0, names=[]))
                    for n in node.names
                ]
                targets = set().union(*(t for t, _ in results))
                states = {s for _, s in results}
                return (
                    targets,
                    "unresolved"
                    if "unresolved" in states
                    else "resolved"
                    if targets
                    else "external"
                    if "external" in states
                    else "standard",
                )
        match = re.search(
            r"""(?:\bfrom\s*|^\s*import\s*|\brequire\s*\(\s*)['"]([^'"]+)['"]""", statement
        )
        return self.javascript(path, match[1]) if match else (set(), "unresolved")
