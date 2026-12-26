# RepoMind verification record

**Phase 1 local checks passed · Phase 2 public indexing in progress**

The design in [BLUEPRINT.md](../BLUEPRINT.md) was approved. The original design documents preserve the plan at the time of review. This record supersedes their pre-implementation status.

## Completed locally

| Gate | Observed result |
| --- | --- |
| Development environment | Windows x64, Node 24.24.0, pnpm 11.25.0, Python 3.12.16, uv 0.14.0. Locked web, API and CPU inference environments. |
| Database | Portable PostgreSQL 17.12 on loopback. Alembic at `002_public_indexes` on development and isolated verification databases. Separate non-owner application role. |
| Backend | 31 pytest cases passed, including browser-bound PKCE, expired and replayed state, rotation, idle expiry, CSRF, logout, throttling, private-repository filtering, transaction-local RLS, Qdrant local mode and public indexing. OAuth responses were simulated. |
| Broker | The native Redis 8.12.2 probe delivered a Celery task to a solo worker and received a matching receipt. The temporary server was stopped. |
| UI | Six Vitest cases passed, including exact line links, retry after failure and cancellation. ESLint, Next route generation, TypeScript, peer checks and the production build passed. |
| Browser and HTTP | Checked desktop dark and mobile light layouts, setup and architecture dialogs, focus return, API connection and unconfigured GitHub state. Native scripts served HTTP 200, API liveness ok and database readiness ready. |
| External stores | Ran the service probes against real, temporary Qdrant 1.21.0 and Neo4j Community 5.26.35 Windows servers. A filtered vector query isolated the intended payload. A rolled-back graph transaction returned one linked node. Both temporary processes were stopped. |
| Inference | Both pinned safetensors loaded and ran offline on CPU. Two finite normalized vectors of dimension 1,024 and two finite single-score reranker outputs. No quality benchmark implied. |
| Dataset | Six distinct repository IDs with frozen head and base commits, three development and three held out. Forty provisional Click and Ky development questions, including four negatives. Fourteen upstream file hashes and 68 evidence ranges verified with `evaluation/verify.py --fetch`. |
| Containers | Standalone Compose 5.8.1 validated all nine service definitions including the checks profile. Checked registry manifests for all seven base images and pinned their digests. |
| Version control | Local main branch. No remote push. Generated secrets, model caches, databases and dependency folders excluded. No user Git identity was configured, so local commits use a command-scoped automation identity. |

## Phase 2 public indexing

The native [explorer](http://127.0.0.1:3000/explore) imports public GitHub snapshots without credentials. These are the counts for one pinned head per project, excluding repeated imports and comparison revisions.

| Repository | Head prefix | Files | Symbols | Chunks |
| --- | --- | ---: | ---: | ---: |
| pallets/click | 433aba86 | 168 | 2,107 | 4,721 |
| sindresorhus/ky | 1feef4d0 | 109 | 1,476 | 3,194 |
| axios/axios | c044b62e | 491 | 1,948 | 6,957 |
| Total | | 768 | 5,531 | 14,872 |

Switching between Click's base and head reused 154 of 168 parses in each direction. Repeating the README import reused all 168. The Axios default branch resolved to the pinned revision and reused all 491. In the browser, selecting `Axios.request` jumped to [line 75](https://github.com/axios/axios/blob/c044b62edc4eca49a19928a12cd480d706054e9f/lib/core/Axios.js#L75). Local fixtures exercised malformed archives, cancelled builds, failed refreshes, retry, unchanged and removed files, and Unicode byte ranges. The non-execution fixture left its sentinel absent.

## Open checks

1. **Full Compose runtime.** Docker Engine and WSL are absent here. Run the [container checks](../README.md#2-linux-container-stack) on a Linux-capable host to verify container build, service DNS, startup ordering, Redis delivery and the Linux worker. The GitHub Actions workflow has not run remotely. No machine-wide software was installed.
2. **GitHub App.** At the user's request, leave live OAuth and controlled private-repository verification pending. Use the [live checklist](../README.md#3-github-app-configuration) before enabling private imports. Do not put credentials in chat.
3. **Evaluation review.** Reference annotations have one author and need independent review before use as final judgments. The remaining 80 questions are planned for later phases. No benchmark results exist.
4. **Phase 2 engineering.** The public development path uses compressed snapshots and in-process scheduling. Durable dispatch, stronger parser isolation, complete Git tree verification, retention and authenticated workspace indexing remain open. See the [implementation notes](decisions/002-public-index.md).

## Resume

Use the [PowerShell commands](../README.md#1-windows-development-without-docker) to repeat local checks, start both servers and index a pinned commit. Keep the caches, credentials and public source database in ignored paths. Continue Phase 2 before starting retrieval.
