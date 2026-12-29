"""Bound archive expansion before inspecting any tar metadata. No filesystem extraction."""

import gzip
import hashlib
import io
import re
import tarfile
from collections import Counter
from pathlib import PurePosixPath

from pathspec import GitIgnoreSpec

from repomind.ingest.github import MIB, Rejected, Snapshot

SKIP_DIRS = {
    ".git",
    "node_modules",
    "dist",
    "build",
    "vendor",
    "target",
    ".venv",
    "venv",
    "__pycache__",
    ".cache",
    ".next",
    "coverage",
    ".tox",
    "out",
    "site-packages",
    ".idea",
    ".vs",
    "generated",
    ".turbo",
}
SECRET = re.compile(
    rb"-----BEGIN [A-Z ]*PRIVATE KEY-----|gh[pousr]_[a-zA-Z0-9]{30,}|github_pat_[a-zA-Z0-9_]{40,}|AKIA[A-Z0-9]{16}|sk-[a-zA-Z0-9_-]{30,}"
)
LANGUAGES = {
    ".py": "Python",
    ".pyi": "Python",
    ".js": "JavaScript",
    ".jsx": "JSX",
    ".cjs": "JavaScript",
    ".mjs": "JavaScript",
    ".ts": "TypeScript",
    ".tsx": "TSX",
    ".mts": "TypeScript",
    ".cts": "TypeScript",
    ".md": "Markdown",
    ".rst": "reStructuredText",
    ".toml": "TOML",
    ".json": "JSON",
    ".yaml": "YAML",
    ".yml": "YAML",
    ".txt": "Text",
    ".css": "CSS",
    ".html": "HTML",
    ".sql": "SQL",
    ".sh": "Shell",
    ".rs": "Rust",
    ".go": "Go",
    ".java": "Java",
    ".rb": "Ruby",
    ".c": "C",
    ".cpp": "C++",
    ".h": "C",
}


def classify(path):
    parts = PurePosixPath(path.lower()).parts
    name = parts[-1]
    if SKIP_DIRS.intersection(parts[:-1]):
        return None, "dependency or build"
    if (
        name.startswith(".env")
        or name in {".npmrc", ".netrc", "credentials", "id_rsa", "id_ed25519"}
        or name.endswith((".pem", ".key", ".pfx", ".jks"))
    ):
        return None, "sensitive"
    if name.endswith(
        (".min.js", ".min.css", ".map", ".lock", "-lock.json", "-lock.yaml", ".generated.ts")
    ):
        return None, "generated"
    language = LANGUAGES.get(PurePosixPath(name).suffix)
    if name in {"dockerfile", "makefile", "license", "readme"}:
        language = "Text"
    return language, None if language else "unsupported"


def unpack(snapshot: Snapshot, checkpoint):
    with gzip.GzipFile(fileobj=io.BytesIO(snapshot.payload)) as stream:
        expanded = stream.read(96 * MIB + 1)
    if len(expanded) > 96 * MIB:
        raise Rejected("Expanded archive exceeds 96 MiB.")
    skipped = Counter()
    sources = {}
    rules = {}
    seen = set()
    remaining = dict(snapshot.blobs or {})
    with tarfile.open(mode="r:", fileobj=io.BytesIO(expanded)) as tar:
        if tar.pax_headers.get("comment") != snapshot.commit:
            raise Rejected("Archive commit identity mismatch.")
        root = None
        for i, member in enumerate(tar):
            if i >= 12000:
                raise Rejected("Archive exceeds 12,000 entries.")
            if i % 100 == 0:
                checkpoint()
            name = member.name
            parts = name.split("/")
            if (
                len(name) > 500
                or any(p in {"", ".", ".."} for p in parts)
                or "\\" in name
                or ":" in name
                or any(ord(c) < 32 or 0xD800 <= ord(c) <= 0xDFFF for c in name)
            ):
                raise Rejected("Unsafe archive path.")
            root = root or parts[0]
            if parts[0] != root or name in seen or (len(parts) == 1 and not member.isdir()):
                raise Rejected("Unexpected archive layout.")
            seen.add(name)
            if member.isdir():
                continue
            if member.type not in (tarfile.REGTYPE, tarfile.AREGTYPE) or member.sparse is not None:
                skipped["link or special"] += 1
                continue
            path = "/".join(parts[1:])
            normalized = None
            if snapshot.blobs is not None:
                expected = remaining.pop(path, None)
                if not expected:
                    raise Rejected("Archive differs from Git tree.")
                # Git's object identifier covers the type, length and original bytes.
                with tar.extractfile(member) as blob:
                    data = blob.read()
                if len(data) != expected[1]:
                    normalized = data.replace(b"\r\n", b"\n")
                    if len(normalized) != expected[1]:
                        raise Rejected("Archive differs from Git tree.")
                    data = normalized
                digest = hashlib.sha1(f"blob {len(data)}\0".encode() + data, usedforsecurity=False)
                if digest.hexdigest() != expected[0]:
                    raise Rejected("Git blob identity mismatch.")
            if parts[-1] == ".gitignore" and member.size > 16384:
                raise Rejected("Ignore rules exceed the supported limit.")
            if member.size < 0 or member.size > MIB:
                skipped["size"] += 1
                continue
            language, reason = classify(path)
            if parts[-1] == ".gitignore":
                if len(rules) >= 128:
                    raise Rejected("Ignore rules exceed the supported limit.")
                spec = tar.extractfile(member).read().decode("utf8").splitlines()
                if len(spec) > 512 or any(len(line) > 512 for line in spec):
                    raise Rejected("Ignore rules exceed the supported limit.")
                rules["/".join(parts[1:-1])] = GitIgnoreSpec.from_lines(spec)
                continue
            if reason:
                skipped[reason] += 1
                continue
            data = normalized if normalized is not None else tar.extractfile(member).read()
            if b"\0" in data or data.startswith(b"version https://git-lfs.github.com/spec/"):
                skipped["binary or LFS"] += 1
            elif data.count(b"\n") > 30000:
                skipped["line count"] += 1
            elif SECRET.search(data):
                skipped["sensitive"] += 1
            elif b"@generated" in data[:512] or b"DO NOT EDIT" in data[:512]:
                skipped["generated"] += 1
            else:
                try:
                    data.decode("utf8")
                except UnicodeDecodeError:
                    skipped["encoding"] += 1
                    continue
                sources[path] = (language, data)
    if remaining:
        raise Rejected("Archive is missing files from the Git tree.")
    for index, path in enumerate(list(sources)):
        if index % 100 == 0:
            checkpoint()
        components = path.split("/")
        for depth in range(len(components)):
            spec = rules.get("/".join(components[:depth]))
            if spec and spec.match_file("/".join(components[depth:])):
                skipped["ignored"] += 1
                del sources[path]
                break
    if not sources:
        raise Rejected("No supported source files found.")
    return sources, dict(skipped)
