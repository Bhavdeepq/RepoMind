# RepoMind verification record

**Phase 3 local retrieval and workflows · Phase 4 development evaluation and metrics**

The consolidated Phase 3 includes retrieval, graph and version work, and generation. See the [local assistant guide](../README.md#offline-assistant-and-evaluation). Current checks include 49 backend tests, nine UI tests, a production build, local model execution and a [40-case lexical evaluation](../evaluation/suite-results.json). Live OAuth and Docker are deferred. The GitHub repository tracks code and reports only.

Migration 004 stores full-revision vectors and request metrics under the same row-level access rules as the source. All 14,872 development chunks have vectors. The local workflow routes tasks, expands two-hop file imports, selects evidence, checks source integrity and falls back when models are unavailable. The [comparison report](../evaluation/comparison.json) covers 102 local requests. Keyword search performed best on these development cases.

Migration 005 persists call graphs. The three local development heads yielded 1,521 static call candidates. Task routing, two-hop calls, extractive fallback, opt-in same-tab recovery, draft export, semantic screening and the production preview were exercised locally. The 120 mechanical lookup checks found 88 expected locations in the top five. Migration 006 adds opt-in revision-scoped durable conversation history. Concurrent retrieval agents contribute evidence to a shared answer. The local model can fall back to an optional compatible provider and then source excerpts. Local tests simulated provider responses. Independent evaluation and a hosted deployment rehearsal remain open. The native build is for local development only. Generated explanations made unsupported claims in local testing, so the explanation route now shows source excerpts.

The latest implementation supersedes the early limitations in decision 002. Migration 003 adds owner isolation, automatic retention and deletion. Public snapshots are checked against recursive Git trees and blob IDs. The three development repositories matched 833 regular blobs before filtering. PostgreSQL stores recoverable jobs with two-minute leases and fenced publication. The native API polls locally. A separate Redis/Celery test published a fixture to PostgreSQL. Windows parser workers use a memory and process limit plus Python audit restrictions. This leaves native extensions outside the Python audit boundary.

The explorer now has **Search or ask**. It ranks original source chunks using BM25 and exact symbol matches, then links to the local viewer and pinned GitHub lines. Search computes statistics on demand and scans the first 16,000 characters per chunk. Independent dense retrieval scans the current revision. Qwen and BGE scoring are limited to a shortlist. No external model calls are needed.

The design in [BLUEPRINT.md](../BLUEPRINT.md) was approved. The original design documents preserve the plan at the time of review. This record supersedes their pre-implementation status.

## Completed locally

| Gate | Observed result |
| --- | --- |
| Development environment | Windows x64, Node 24.24.0, pnpm 11.25.0, Python 3.12.16, uv 0.14.0. Locked web, API and CPU inference environments. |
| Database | Portable PostgreSQL 17.12 on loopback. Alembic at `005_graph` on development and isolated verification databases. Separate non-owner application role. |
| Backend | 42 pytest cases passed, including browser-bound PKCE, expired and replayed state, rotation, idle expiry, CSRF, logout, throttling, private-repository filtering, transaction-local RLS, Qdrant local mode and public indexing. OAuth responses were simulated. |
| Broker | The native Redis 8.12.2 probe delivered a Celery task to a solo worker and received a matching receipt. The temporary server was stopped. |
| UI | Nine Vitest cases passed, including exact line links, retry after failure and cancellation. ESLint, Next route generation, TypeScript, peer checks and the production build passed. |
| Browser and HTTP | Checked desktop dark and mobile light layouts, setup and architecture dialogs, focus return, API connection and unconfigured GitHub state. Native scripts served HTTP 200, API liveness ok and database readiness ready. |
| External stores | Ran the service probes against real, temporary Qdrant 1.21.0 and Neo4j Community 5.26.35 Windows servers. A filtered vector query isolated the intended payload. A rolled-back graph transaction returned one linked node. Both temporary processes were stopped. |
| Inference | Both pinned safetensors loaded and ran offline on CPU. Two finite normalized vectors of dimension 1,024 and two finite single-score reranker outputs. No quality benchmark implied. |
| Dataset | Six distinct repository IDs with frozen head and base commits, three development and three held out. Forty provisional Click and Ky development questions, including four negatives. Fourteen upstream file hashes and 68 evidence ranges verified with `evaluation/verify.py --fetch`. |
| Containers | Standalone Compose 5.8.1 validated all nine service definitions including the checks profile. Checked registry manifests for all seven base images and pinned their digests. |
| Version control | Public GitHub main branch. Generated secrets, model caches, databases and dependency folders excluded. No user Git identity was configured, so local commits use a command-scoped automation identity. |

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
3. **Evaluation review.** Reference annotations have one author and need independent review before use as final judgments. The remaining 80 questions are planned for later phases. The top five lexical results covered all required evidence groups in 18 of 36 answerable cases.
4. **Workspace access.** Simulated sessions verified owner isolation and CSRF enforcement. The workspace accepts public repositories only. Live authorization and private imports stay deferred.

## Resume

Use the [PowerShell commands](../README.md#1-windows-development-without-docker) to repeat local checks, start both servers and index a pinned commit. Keep the caches, credentials and public source database in ignored paths. Use the comparison report to guide further retrieval work.
