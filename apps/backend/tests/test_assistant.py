from repomind.retrieval import assistant


def test_graph_resolves_relative_imports_only():
    paths = {"lib/utils.js", "lib/helper.ts", "src/app/code.py"}
    assert assistant.resolve("lib/main.js", "import x from './utils.js'", paths) == "lib/utils.js"
    assert assistant.resolve("lib/main.ts", "import x from './helper.js'", paths) == "lib/helper.ts"
    assert assistant.resolve("src/app/main.py", "from .code import run", paths) == "src/app/code.py"
    assert assistant.resolve("lib/main.ts", "import x from 'external'", paths) is None
    python_paths = {"apps/backend/src/repomind/security/sessions.py"}
    assert assistant.resolve(
        "apps/backend/src/main.py", "from repomind.security.sessions import identity", python_paths
    ) == next(iter(python_paths))
    assert (
        assistant.resolve(
            "main.py",
            "from repomind.security.sessions import identity",
            python_paths | {"other/src/repomind/security/sessions.py"},
        )
        is None
    )


def test_investigators_are_bounded():
    from repomind.retrieval.workflow import decompose

    assert decompose("first and then second and also third and then fourth") == [
        "first",
        "second",
        "third",
    ]


def test_two_hops_and_cycle():
    edges = [{"path": p, "target": t} for p, t in [("b", "a"), ("c", "b"), ("a", "c"), ("d", "c")]]
    walked = assistant.traverse(edges, "a")
    assert [(e["path"], e["hops"]) for e in walked if e["direction"] == "in"] == [
        ("b", 1),
        ("c", 2),
    ]


def test_fusion_and_intent():
    from repomind.retrieval.vector import fuse
    from repomind.retrieval.workflow import plan

    assert fuse(["x", "both"], ["y", "both"])[0] == "both"
    assert plan("write tests for add", "auto") == "tests"
    assert plan("debug a crash", "docs") == "docs"
    assert plan("what breaks if add changes", "auto") == "impact"


def test_grounding_and_invalid_selection(monkeypatch):
    hit = {"symbol": "run", "path": "main.py", "snippet": "def run(): pass", "start": 1}
    data = {"results": [hit], "edges": []}
    monkeypatch.setattr(assistant, "infer", lambda _: {"order": [0], "draft": "invented"})
    result = assistant.complete(data, {"mode": "explain"})
    assert "invented" not in result["draft"] and hit["snippet"] in result["draft"]
    monkeypatch.setattr(assistant, "infer", lambda _: {"order": [99]})
    assert assistant.complete(data, {"mode": "docs"})["route"] == "source fallback"
