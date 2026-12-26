from repomind.retrieval import assistant


def test_graph_resolves_relative_imports_only():
    paths = {"lib/utils.js", "lib/helper.ts", "src/app/code.py"}
    assert assistant.resolve("lib/main.js", "import x from './utils.js'", paths) == "lib/utils.js"
    assert assistant.resolve("lib/main.ts", "import x from './helper.js'", paths) == "lib/helper.ts"
    assert assistant.resolve("src/app/main.py", "from .code import run", paths) == "src/app/code.py"
    assert assistant.resolve("lib/main.ts", "import x from 'external'", paths) is None


def test_grounding_and_invalid_selection(monkeypatch):
    hit = {"symbol": "run", "path": "main.py", "snippet": "def run(): pass", "start": 1}
    data = {"results": [hit], "edges": []}
    monkeypatch.setattr(assistant, "infer", lambda _: {"order": [0], "draft": "invented"})
    result = assistant.complete(data, {"mode": "explain"})
    assert "invented" not in result["draft"] and hit["snippet"] in result["draft"]
    monkeypatch.setattr(assistant, "infer", lambda _: {"order": [99]})
    assert assistant.complete(data, {"mode": "docs"})["route"] == "source fallback"
