import numpy as np

from repomind.parsing.structure import analyze
from repomind.retrieval import claims
from repomind.retrieval.assistant import resolve
from repomind.retrieval.symbols import project, trace


def test_calls_resolve_named_imports_and_two_hops():
    files = {
        "a.py": analyze(
            "Python", "from b import run as start\ndef main():\n    start()\n    other.start()"
        ),
        "b.py": analyze("Python", "def run(): end()\ndef end(): run()"),
    }
    result = project(files, resolve)
    assert result["unresolved"] == 1
    assert ["a.py", "main", "b.py", "run", 3] in result["edges"]
    outgoing = trace(result["edges"], "a.py", "main")
    assert [(e[3], n, d) for e, n, d in outgoing] == [("run", 1, "out"), ("end", 2, "out")]


def test_method_and_ambiguous_binding():
    files = {"lib.ts": analyze("TypeScript", "class Cart {add(){this.save()} save(){} }")}
    assert project(files, resolve)["edges"] == [["lib.ts", "Cart.add", "lib.ts", "Cart.save", 1]]
    files = {"a.py": analyze("Python", "def a(): pass\ndef a(): pass\ndef b(): a()")}
    assert not project(files, resolve)["edges"]


def test_contradiction_withholds_draft(monkeypatch):
    monkeypatch.setattr(claims, "MODEL", __import__("pathlib").Path(__file__).parent)
    monkeypatch.setattr(claims, "score", lambda _: np.array([[0.98, 0.01, 0.01]]))
    result = {
        "draft": "The function always returns true.",
        "results": [{"snippet": "return False"}],
    }
    from pathlib import Path

    monkeypatch.setattr(Path, "exists", lambda _: True)
    assert "0 of 1" in claims.assess(result)
    assert "withheld" in result["draft"]
