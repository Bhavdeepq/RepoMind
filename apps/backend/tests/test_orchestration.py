import httpx
import pytest

from repomind.retrieval import agents, providers


def test_provider_failover_and_denial(monkeypatch):
    monkeypatch.setenv("REPOMIND_BACKUP_URL", "https://backup.invalid/v1/chat/completions")
    monkeypatch.setenv("REPOMIND_BACKUP_MODEL", "mock")
    monkeypatch.setenv("REPOMIND_BACKUP_HOST", "backup.invalid")
    monkeypatch.setenv("REPOMIND_BACKUP_KEY", "test-only")
    sent = []

    def respond(req):
        sent.append(req)
        assert req.headers["authorization"] == "Bearer test-only"
        return httpx.Response(200, json={"choices": [{"message": {"content": "Draft [1]"}}]})

    backup = providers.backup
    monkeypatch.setattr(providers, "backup", lambda p: backup(p, httpx.MockTransport(respond)))

    def failed(p):
        raise RuntimeError("busy")

    payload = {"docs": ["def run(): pass"], "mode": "docs", "query": "document run"}
    with pytest.raises(RuntimeError):
        providers.generate(failed, payload, 1)
    assert not sent
    name, result = providers.generate(failed, {**payload, "allow_external": True}, 1)
    assert name == "backup" and result["draft"] == "Draft [1]" and len(sent) == 1
    monkeypatch.setenv("REPOMIND_BACKUP_HOST", "other.invalid")
    with pytest.raises(RuntimeError):
        providers.generate(failed, {**payload, "allow_external": True}, 1)
    assert len(sent) == 1


def test_specialist_evidence_reaches_writer(monkeypatch):
    def worker(engine, owner, job, query, role):
        assert owner == "caller" and job == "revision"
        return [{"evidenceId": query + "-" + role}]

    monkeypatch.setattr(agents, "investigate", worker)
    results, trace = agents.coordinate(
        None, "caller", "revision", ["alpha", "beta"], "tests", [{"evidenceId": "seed"}]
    )
    assert [i["role"] for i in trace] == ["implementation", "implementation", "semantic", "tests"]
    assert {i["evidenceId"] for i in results} == {
        "seed",
        "alpha-implementation",
        "beta-implementation",
        "alpha-semantic",
        "test alpha-tests",
    }
