"""Tree-sitter runs in a separate interpreter, reading JSON lines from stdin."""

import json
import sys
from bisect import bisect_right

import tree_sitter_javascript as javascript
import tree_sitter_python as python
import tree_sitter_typescript as typescript
from tree_sitter import Language, Parser

GRAMMARS = {
    "Python": python.language,
    "JavaScript": javascript.language,
    "JSX": javascript.language,
    "TypeScript": typescript.language_typescript,
    "TSX": typescript.language_tsx,
}
KINDS = {
    "function_definition": "function",
    "class_definition": "class",
    "function_declaration": "function",
    "generator_function_declaration": "function",
    "class_declaration": "class",
    "abstract_class_declaration": "class",
    "interface_declaration": "interface",
    "type_alias_declaration": "type",
    "method_definition": "method",
    "method_signature": "method",
    "function_signature": "function",
}
IMPORTS = {"import_statement", "import_from_statement", "import_alias"}
TARGET_BYTES = 1600


def chunks(data, anchors, breaks):
    """Partition consecutive lines. Prefer whole declarations, then statement boundaries."""
    lines = data.split(b"\n")
    if lines[-1] == b"":
        lines.pop()
    offsets = [0]
    for line in lines:
        offsets.append(min(len(data), offsets[-1] + len(line) + 1))
    boundaries = sorted({1, len(lines) + 1, *anchors})
    stops = sorted(breaks)
    result = []
    for start, limit in zip(boundaries, boundaries[1:], strict=False):
        while start < limit:
            end = min(
                limit - 1, max(start, bisect_right(offsets, offsets[start - 1] + TARGET_BYTES) - 1)
            )
            if end < limit - 1:
                i = bisect_right(stops, end)
                if i and stops[i - 1] >= start:
                    end = stops[i - 1]
            result.append(
                {
                    "start": start,
                    "end": end,
                    "startByte": offsets[start - 1],
                    "endByte": offsets[end],
                }
            )
            start = end + 1
    return result


def analyze(language, source):
    raw = source.encode()
    symbols, imports, calls = [], [], []
    anchors, breaks = set(), set()
    status = "text"
    if language in GRAMMARS:
        tree = Parser(Language(GRAMMARS[language]())).parse(raw)
        status = "partial" if tree.root_node.has_error else "parsed"
        stack = [(tree.root_node, "", "")]
        while stack:
            node, prefix, parent_kind = stack.pop()
            kind = KINDS.get(node.type)
            if node.type in {"variable_declarator", "public_field_definition", "pair"}:
                value = node.child_by_field_name("value")
                if value and value.type in {
                    "arrow_function",
                    "function_expression",
                    "generator_function",
                }:
                    kind = "function"
            label = node.child_by_field_name("name") or node.child_by_field_name("key")
            if kind and label:
                if kind == "function" and parent_kind in {"class", "interface"}:
                    kind = "method"
                prefix = (prefix + "." if prefix else "") + label.text.decode()[:200]
                prefix = prefix[-512:]
                parent_kind = kind
                decl = node
                while decl.parent and decl.parent.type in {
                    "decorated_definition",
                    "export_statement",
                    "lexical_declaration",
                    "variable_declaration",
                }:
                    decl = decl.parent
                start = decl.start_point.row + 1
                end = max(start, decl.end_point.row + int(decl.end_point.column > 0))
                anchors.update([start, end + 1])
                symbols.append(
                    {
                        "name": prefix,
                        "kind": kind,
                        "start": start,
                        "end": end,
                        "startByte": decl.start_byte,
                        "endByte": decl.end_byte,
                    }
                )
            if node.type in {"call", "call_expression", "new_expression"} and prefix:
                callee = node.child_by_field_name("function") or node.child_by_field_name(
                    "constructor"
                )
                if callee and callee.end_byte - callee.start_byte <= 200:
                    calls.append(
                        {
                            "caller": prefix,
                            "callee": callee.text.decode(),
                            "line": node.start_point.row + 1,
                        }
                    )
                if len(calls) > 12000:
                    raise ValueError("Call budget exceeded")
            if node.type in IMPORTS:
                imports.append(
                    {
                        "line": node.start_point.row + 1,
                        "text": node.text[:512].decode(errors="replace"),
                    }
                )
            if node.type.endswith(("_statement", "_declaration", "_definition")):
                breaks.add(node.end_point.row + 1)
            stack.extend((child, prefix, parent_kind) for child in reversed(node.named_children))
            if len(symbols) + len(imports) > 4000:
                raise ValueError("Too many declarations")
    elif language == "Markdown":
        anchors.update(i for i, line in enumerate(raw.split(b"\n"), 1) if line.startswith(b"#"))
    return {
        "status": status,
        "symbols": symbols,
        "imports": imports,
        "calls": calls,
        "chunks": chunks(raw, anchors, breaks),
    }


if __name__ == "__main__":
    from pathlib import Path

    sys.path.insert(0, str(Path(__file__).resolve().parent))
    from limits import isolate

    isolate()
    written = 0
    for request in sys.stdin.buffer:
        line = json.dumps(analyze(*json.loads(request)))
        written += len(line)
        if written > 16 * 1024 * 1024:
            raise ValueError("Too many parse results")
        print(line, flush=True)
