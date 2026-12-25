# Phase 1 verification record

**25 December 2026 · Local code snapshot `27c0af4` · Phase 2 on hold**

The design in [BLUEPRINT.md](../BLUEPRINT.md) was approved. The original design documents preserve the plan at the time of review. This record supersedes their pre-implementation status.

## Completed locally

| Gate | Observed result |
| --- | --- |
| Development environment | Windows x64, Node 24.24.0, pnpm 11.25.0, Python 3.12.16, uv 0.14.0. Locked web, API and CPU inference environments. |
| Database | Portable PostgreSQL 17.12 on loopback. Fresh Alembic upgrade to `001_identity`. Separate non-owner application role and isolated verification database. |
| Backend | 12 pytest cases passed. Includes browser-bound PKCE flow, expired and replayed state, rotation, idle expiry, CSRF, logout, throttling, private-repository filtering, transaction-local RLS, Qdrant local mode and a JSON Celery worker round-trip on memory transport. GitHub responses were simulated by an HTTP transport in tests. |
| UI | Three Vitest cases passed. ESLint, Next route generation, TypeScript, strict peers and production build passed. Repeated with clean dependency installation from source and lockfile in a separate directory. |
| Browser and HTTP | Checked desktop dark and mobile light layouts, setup and architecture dialogs, focus return, API connection and unconfigured GitHub state. Native scripts served HTTP 200, API liveness ok and database readiness ready. |
| External stores | Ran the service probes against real, temporary Qdrant 1.21.0 and Neo4j Community 5.26.35 Windows servers. A filtered vector query isolated the intended payload. A rolled-back graph transaction returned one linked node. Both temporary processes were stopped. |
| Inference | Both pinned safetensors loaded and ran offline on CPU. Two finite normalized vectors of dimension 1,024 and two finite single-score reranker outputs. No quality benchmark implied. |
| Dataset | Six distinct repository IDs with frozen head and base commits, three development and three held out. Twenty provisional Click development questions, including two negatives. Seven upstream file hashes and 35 gold spans verified with `evaluation/verify.py --fetch`. |
| Containers | Standalone Compose 5.8.1 validated all nine service definitions including the checks profile. Checked registry manifests for all seven base images and pinned their digests. |
| Version control | Local main branch. No remote push. Generated secrets, model caches, databases and dependency folders excluded. No user Git identity was configured, so local commits use a command-scoped automation identity. |

## Open checks

1. **Full Compose runtime.** Docker Engine and WSL are absent here. Run the [container checks](../README.md#2-linux-container-stack) on a Linux-capable host to verify container build, service DNS, startup ordering, Redis delivery and the Linux worker. The GitHub Actions workflow has not run remotely. No machine-wide software was installed.
2. **GitHub App.** At the user's request, leave live OAuth and controlled private-repository verification pending. Use the [live checklist](../README.md#3-github-app-configuration) before enabling private imports. Do not put credentials in chat.
3. **Evaluation review.** Reference annotations have one author and need independent review before use as final judgments. The remaining 100 questions are planned for later phases. No benchmark results exist.

## Resume

From the project root in PowerShell 7, run `pwsh -NoProfile -File .\scripts\Local.ps1 Verify` and `pwsh -NoProfile -File .\scripts\Local.ps1 Model`. Use the README for server launch and shutdown. The local scripts keep caches and credentials under ignored paths. Do not publish these folders.

Next engineering objective after closing the integration gates is bounded Git object acquisition and offline source parsing. No Phase 2 implementation has started.
