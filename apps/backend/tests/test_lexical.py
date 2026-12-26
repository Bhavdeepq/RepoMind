from types import SimpleNamespace
from unittest.mock import MagicMock

from repomind.retrieval.lexical import Search, outside_revision, search


def test_observations_and_predictions_are_distinct_from_code_behavior():
    assert outside_revision("What will our team deploy next year?")
    assert outside_revision("Which option did the previous operator use?")
    assert not outside_revision("What will the user see after a failed request?")
    assert not outside_revision("Where is the production retry policy defined?")


def first_path(query, files=None):
    db = MagicMock()
    rows = []
    if files is None:
        files = {
            path: "retry(): pass" for path in ["docs/guide.md", "tests/parser.py", "src/parser.py"]
        }
    for path, body in files.items():
        source = "def " + body
        rows.append(
            SimpleNamespace(
                path=path,
                source=source,
                id=path,
                digest="abc",
                analysis={
                    "symbols": [{"start": 1, "name": body.split("(")[0]}],
                    "chunks": [{"start": 1, "end": 1, "startByte": 0, "endByte": len(source)}],
                },
            )
        )
    db.execute.return_value.yield_per.return_value = rows
    return search(db, "job", Search(query=query, topK=1))["results"][0]["path"]


def test_inflected_query_prefers_implementation():
    assert first_path("how are retries handled") == "src/parser.py"


def test_single_symbol_does_not_override_question_context():
    files = {
        "src/tools.py": "delay(): pass",
        "src/policy.py": "schedule(): return delay * retry_limit",
    }
    assert first_path("delay", files) == "src/tools.py"
    assert first_path("how does retry limit affect delay", files) == "src/policy.py"


def test_explicit_tests_and_stack_frames_override_source_preference():
    assert first_path("retry test") == "tests/parser.py"
    assert first_path("retry docs/guide.md:1") == "docs/guide.md"
