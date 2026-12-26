from types import SimpleNamespace
from unittest.mock import MagicMock

from repomind.retrieval.lexical import Search, search


def first_path(query):
    db = MagicMock()
    rows = []
    for path in ["docs/guide.md", "tests/parser.py", "src/parser.py"]:
        source = "def retry(): pass"
        rows.append(
            SimpleNamespace(
                path=path,
                source=source,
                id=path,
                digest="abc",
                analysis={
                    "symbols": [{"start": 1, "name": "retry"}],
                    "chunks": [{"start": 1, "end": 1, "startByte": 0, "endByte": len(source)}],
                },
            )
        )
    db.execute.return_value.yield_per.return_value = rows
    return search(db, "job", Search(query=query, topK=1))["results"][0]["path"]


def test_inflected_query_prefers_implementation():
    assert first_path("how are retries handled") == "src/parser.py"


def test_explicit_tests_and_stack_frames_override_source_preference():
    assert first_path("retry test") == "tests/parser.py"
    assert first_path("retry docs/guide.md:1") == "docs/guide.md"
