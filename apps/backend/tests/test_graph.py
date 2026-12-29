import numpy as np

from repomind.parsing.structure import analyze
from repomind.retrieval import claims
from repomind.retrieval.assistant import resolve
from repomind.retrieval.imports import Imports
from repomind.retrieval.symbols import project, trace


def test_import_origins_and_namespace_members():
    index = Imports(
        {
            "app/src/pkg/a.py",
            "app/src/pkg/b.py",
            "app/jobs/celery.py",
            "tools/local.py",
            "other/local.py",
        },
        {"app/pyproject.toml": '[project]\ndependencies=["celery[redis]>=5"]'},
    )

    def lookup(stmt):
        return index.identify("app/jobs/celery.py", stmt)

    assert lookup("from celery import Celery") == (set(), "external")
    assert lookup("import os") == (set(), "standard")
    assert lookup("from pkg import a, b as second") == (
        {"app/src/pkg/a.py", "app/src/pkg/b.py"},
        "resolved",
    )
    assert lookup("from nowhere import missing") == (set(), "unresolved")
    assert index.identify("tools/main.py", "import local")[0] == {"tools/local.py"}
    assert index.identify("app/src/pkg/b.py", "from . import a")[0] == {"app/src/pkg/a.py"}


def test_aliases_are_scoped_and_ambiguous_imports_stay_unresolved():
    files = {
        "web/src/header/index.tsx",
        "web/src/util.ts",
        "web/src/util.tsx",
        "other/src/header.ts",
    }
    index = Imports(
        files,
        {
            "web/tsconfig.json": '{"compilerOptions":{"paths":{"@/*":["./src/*"]}}}',
            "web/package.json": '{"dependencies":{"@scope/ui":"1"}}',
        },
    )
    assert index.identify("web/a.ts", "import Header from '@/header'")[0] == {
        "web/src/header/index.tsx"
    }
    assert index.identify("other/b.ts", "import Header from '@/header'")[1] == "unresolved"
    assert index.identify("web/a.ts", "import '@/util'")[1] == "unresolved"
    assert index.identify("web/a.ts", "import '@scope/ui/icon'")[1] == "external"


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
