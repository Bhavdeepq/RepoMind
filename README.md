# RepoMind

RepoMind is a read-only codebase explorer built with Next.js, FastAPI, PostgreSQL and Tree-sitter. Index a public GitHub repository at a specific commit, search symbols and keywords with BM25, and jump to the original source lines. The local assistant reranks source snippets, traces imports up to two hops and drafts tests, debugging notes and documentation. Private imports remain disabled.

## Reading the graph

The graph counts unique file pairs separately from import statements. One statement can reference several local modules. Python imports use package paths, nearby source roots and sibling modules. JavaScript and TypeScript support relative paths, directory entry points and explicit path mappings in indexed JSON configuration files. Standard library imports and recognized external dependencies have separate counts. Select the unresolved count to inspect up to 100 source locations. Missing files, undeclared dependencies, ambiguous names and unsupported configuration can leave gaps.

## Offline assistant and evaluation

After the native setup below, open **Search or ask** in the [explorer](http://127.0.0.1:3000/explore). Try `Where is Axios.request defined?` on axios/axios. Select a source reference to jump to the matching line. Follow-up mode includes up to 120 characters from the last question for the current revision. Compare uses the most recent other indexed commit of the same repository.

Choose **Repository graph** to see every indexed file grouped by folder. Arrows point from the importing file to the imported file. **Folders** combines imports between directories. Select a folder to return to its files. Scroll to zoom, drag the background to pan, or drag a node to move it. **Locate** centers the selected file, **Fit** returns to the overview and **Reset** restores the layout. Select a connection and choose **Open selected file** to inspect the code. Only statically resolved imports are shown. External and dynamic imports can remain unresolved.

After a public import finishes, the 3D map opens automatically. Select a name to highlight its connections, then choose **Open selected file** to read the code. Zoom in for crowded names or use the file list to find any path. Choose **3D view** to rotate a spatial view of the same indexed files and resolved imports. Hover over a dot to see its path or click it to select a file. Use the file selector for keyboard navigation and return to **2D map** to inspect import directions. The 3D view requires WebGL and disables automatic rotation when reduced motion is requested. The homepage shows an animated overview of the latest indexed public project, or a labeled example when no project is available.

Run these commands from the project root in PowerShell 7. The model setup downloads pinned safetensors once, about 3.3 GB total. The two evaluation commands require a running native API and the Click and Ky development heads in [the manifest](evaluation/datasets/manifest.json).

```powershell
pwsh -NoProfile -File .\scripts\Local.ps1 Verify -SkipCompose
pwsh -NoProfile -File .\scripts\Local.ps1 Model
$env:HF_HOME = "$PWD\.local\hf"
$env:HF_HUB_DISABLE_XET = "1"
.\services\inference\.venv\Scripts\python.exe .\services\inference\answer.py --download
.\apps\backend\.venv\Scripts\python.exe .\evaluation\local.py
.\apps\backend\.venv\Scripts\python.exe .\evaluation\compare.py
```

POST `/api/v1/public/indexes/{job}/ask` accepts a query, optional previous question and mode (`auto`, `explain`, `impact`, `calls`, `debug`, `docs`, `tests`, or `compare` with a base job ID). The workspace equivalent uses the same session checks as search. The event stream emits progress and an answer. The UI displays the final result. Local inference uses a single worker with offline model loading. Concurrent requests can fall back to lexical matches.

**Search or ask** offers keyword, vector and hybrid search. New imports on the Windows launcher publish lexical results first. When the local AVX2 encoder is installed, the worker then stores 384-dimensional MiniLM embeddings for every chunk in PostgreSQL. Reimport older snapshots after model setup. An exact cosine scan covers the full selected revision using the first 64 tokens of each contextualized chunk. Hybrid retrieval uses reciprocal rank fusion and preserves exact symbol matches. The search API accepts `mode` values `lexical`, `dense` and `hybrid`. A missing index leaves keyword search available.

Auto mode selects a task by intent. The assistant combines lexical and hybrid candidates, then adds up to three snippets from a cycle-safe, two-hop traversal of static imports. The graph covers files, with unresolved imports omitted. Qwen3 embeddings score that shortlist, reciprocal rank fusion combines ranks and BGE reranks up to six candidates. Exact symbols can be pinned first. Source answers show literal excerpts. Qwen2.5-Coder produces unverified debugging, documentation and test drafts with a 112-token cap. Inspect the linked evidence before relying on drafts. RepoMind never executes them. Before releasing an answer the server rechecks the revision, digest, path, line bounds and snippet. This verifies source references only. Generated statements can still be wrong.

GET `/api/v1/public/indexes/{job}/metrics` or the workspace equivalent reports revision-specific request counts, p95 latency, output tokens, fallbacks and indexed vectors. The usage table excludes prompts and source. Zero API spend refers to local inference and excludes hardware and electricity. Metrics and embeddings cascade on revision deletion.

### Saved history and bounded investigations

Turn on **Save answers in local database** in the explorer to store a question and its verified response for the selected revision. Use **Resume saved answer** after restarting the app. **Clear saved history** removes those answers. The shared public index shares this history with users of this device. The workspace index requires the existing authenticated session and is isolated by row-level security. Deleting the indexed revision also deletes its history.

Questions joined with “and then”, “and also” or “as well as” are split into up to three scoped investigations. The coordinator dispatches implementation, semantic and test specialists through a three-thread pool. Each uses its own scoped transaction. The coordinator reserves evidence from each specialist before the model ranks passages, then runs the source and draft checks. The specialists use deterministic retrieval tools. They share a single local generation worker.

### Backup inference

The default route runs entirely locally. To use an optional OpenAI-compatible backup, set `REPOMIND_BACKUP_URL` to a loopback HTTP chat completions endpoint and `REPOMIND_BACKUP_MODEL` in the API environment. Remote HTTPS requires an exact `REPOMIND_BACKUP_HOST`, a server-side `REPOMIND_BACKUP_KEY` and explicit `allow_external: true` on that individual API request. The browser does not request external access. A permitted backup receives the question and up to three source snippets. Redirects and environment proxies are disabled. Backup prices are untracked. If both routes fail the service returns a source excerpt.

Opt-in history uses PostgreSQL migration 006. The history endpoint at `/api/v1/public/indexes/{job}/history` supports GET for the latest 30 answers and DELETE for the full revision history. Turning saving off stops future saves and clears the tab cache. Use **Clear saved history** to delete database rows. Public history is shared, including deletion rights. Only save non-sensitive material there.

### Full annotated development run

Run `.\apps\backend\.venv\Scripts\python.exe .\evaluation\suite.py` after indexing both manifest revisions of Click and Ky. The [40-case report](evaluation/suite-results.json) measures lexical top-five overlap per requested revision. On the same 36 answerable development cases, top-five coverage of at least one evidence group rose from 27 to 28. Full coverage rose from 17 to 18. Adjacent matching chunks in the same file can provide a bounded ranking boost. Multiword searches reward distinct matching terms, qualified names and inflected method names. A common function name alone no longer overrides the rest of the question. Single-token lookups retain literal ranking. All four negative controls now return no candidates. The assistant also declined each in local streaming checks. This rule-based filter recognizes some questions about observed activity or future decisions. It can miss paraphrases or decline legitimate questions. Answer correctness and independent held-out review remain unmeasured.

### Trace, resume and review

Choose **Trace symbol calls** and enter `Axios.request`. Migration 005 stores the static graph in PostgreSQL when a revision is first queried. Named imports, direct local calls and selected `this` and `self` references can resolve. The graph omits ambiguous bindings and does not establish runtime dispatch. Repeated names such as `fetch` can identify hundreds of locations. Add a frame such as `lib/core/Axios.js:75 Axios.request` to narrow a result.

**Save answers in local database** is off by default. When enabled, the app stores questions, responses and cited snippets locally. Use the clear control to remove saved answers. Keep this off on shared devices. **Save draft and sources** exports plain text for manual review.

The local workflow selects a task, retrieves candidates, follows call and import links, checks source integrity and screens up to four prose claims against three excerpts with a pinned DeBERTa NLI model. The screen can miss incorrect statements, especially about code. It withholds strong contradictions and checks fenced Python tests for syntax. When inference is unavailable, an extractive fallback returns source. All inference runs locally.

### Rehearse a release

Run the native API and complete the verification build first. Install the model files using the download command above. Index the three pinned development heads and allow vector indexing to finish. The preview command starts a temporary production Next.js process on loopback port 3198, checks routes and assets, then stops it. For an interactive production build, stop the development web server and omit `-Smoke` to use port 3000.

```powershell
pwsh -NoProfile -File .\scripts\Preview.ps1 -Smoke
.\apps\backend\.venv\Scripts\python.exe .\evaluation\release.py
```

The [symbol smoke checks](evaluation/release-checks.json) located 88 of 120 sampled definitions within five results using names alone. Click scored 40/40, Ky 9/40 and Axios 39/40. Of the Ky samples, 35 had names occurring more than five times in the sampled files. These mechanical checks are separate from the human evaluation plan. Keep this build on loopback. Live credentials, container startup, independent adjudication and a hosted release have not been verified.

### Local retrieval comparison

[Measured on Click and Ky](evaluation/comparison.json) using the same 34 development questions and pinned commits across all three modes. MRR@5 averages the reciprocal rank of the first overlapping reference, with zero for misses.

| Search | Hit@5 | MRR@5 | Local p95 |
| --- | ---: | ---: | ---: |
| Keyword + exact symbols | 16/34 | 0.280 | 281 ms |
| Vector | 7/34 | 0.186 | 328 ms |
| Hybrid | 10/34 | 0.207 | 297 ms |

Keyword search remains the default based on these results. This small development sample cannot establish general performance.

The [pilot report](evaluation/pilot-results.json) measures lexical retrieval only. For 16 of 34 eligible development questions at least one of the first five results overlapped an annotated line range in the correct file. Negative controls and cross-revision questions were excluded. An overlap does not measure answer accuracy. Timings are machine-specific.

[Blueprint](BLUEPRINT.md) · [Verification record](docs/project-state.md) · [Decisions](docs/decisions/001-foundation.md) · [Evaluation rubric](evaluation/rubric.md)

## Local indexing and search

Use **Search code** in the explorer to search the selected revision. Select a snippet to jump to its source. The local API accepts POST requests at `/api/v1/public/indexes/{job}/search` with JSON `{"query":"Axios.request","topK":8}` and the local headers below. DELETE on `/api/v1/public/indexes/{job}` removes local copies of that commit. Each scope keeps up to two copies of each of the three most recently indexed commits per repository. The corresponding `/api/v1/workspace/indexes` routes require a session and CSRF protection on mutations.

The native API starts the database queue worker. Use `pwsh -NoProfile -File .\scripts\Local.ps1 Verify -SkipCompose` for local checks, followed by the broker check below. See the [latest status](docs/project-state.md) for the isolation and retrieval limits.

## 1. Windows development without Docker

Use PowerShell 7.3 or newer on Windows x64. The native path uses Node 24, pnpm 11.25.0, Python 3.12, uv 0.14.0 and a checksum-verified portable PostgreSQL 17.12 distribution. It uses existing tools on PATH or the bundled runtime on this machine. The first run may need network access. No database service or WSL installation is required.

From the current user's Windows PowerShell, the following starts the bundled PowerShell 7 shell if `pwsh` is unavailable. Skip this step when already using PowerShell 7.3+.

```powershell
& "$HOME\.cache\codex-runtimes\codex-primary-runtime\dependencies\native\powershell\pwsh.exe" -NoProfile
```

In the project directory, run the verification step before starting the frontend. On a clean machine with developer tools on PATH, the same script works without the bundled runtime.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
pwsh -NoProfile -File .\scripts\Local.ps1 Verify
```

This generates a local `.env` once, initializes a private database on 127.0.0.1 port 55432, creates a non-owner application role and migrates the dedicated `repomind_verify` database. It runs Ruff, pytest, the offline dataset validator, locked pnpm installation, peer checks, ESLint, Next.js type generation, TypeScript, Vitest, the production build and Compose configuration validation when the CLI is present. The script stops on a failed command. Stop an existing standalone production server before rebuilding on Windows since it holds a lock on its output directory.

To repeat the broker, source and model checks, use the following commands. The broker probe uses a checksum-verified third-party Redis for Windows 8.12.2 build under `.local`, starts a temporary password-protected loopback instance and checks Celery delivery. The source check fetches pinned public files. The first model run downloads approximately 2.3 GB of safetensors under `.local/hf`. Its sample inputs are synthetic strings. No paid API key is needed.

```powershell
pwsh -NoProfile -File .\scripts\CheckBroker.ps1
.\apps\backend\.venv\Scripts\python.exe .\evaluation\verify.py --fetch
pwsh -NoProfile -File .\scripts\Local.ps1 Model
```

Start FastAPI in terminal A. This migrates the local development database, separate from the verification database.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
pwsh -NoProfile -File .\scripts\Local.ps1 Api
```

Start Next.js in terminal B.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
pwsh -NoProfile -File .\scripts\Local.ps1 Web
```

Open [RepoMind](http://localhost:3000). Keep the browser hostname identical to `APP_ORIGIN` when testing sign-in. Use a third terminal to check the API and the same-origin proxy.

```powershell
Invoke-RestMethod http://127.0.0.1:8000/internal/ready
Invoke-RestMethod http://localhost:3000/api/v1/health/live
Invoke-RestMethod http://localhost:3000/api/v1/openapi.json | Select-Object info
```

Expect `ready`, a live response with `status = ok` and the API title. Blank GitHub settings leave sign-in unconfigured. The local public explorer works without sign-in. Use Ctrl+C in each server terminal to stop them, then run the following from the root.

```powershell
pwsh -NoProfile -File .\scripts\Local.ps1 StopDatabase
```

### Index a public repository

Open [Explore](http://127.0.0.1:3000/explore), select **Import**, enter `pallets/click` and optionally paste the full lowercase commit SHA. An empty SHA follows the default branch once. Refresh resolves the latest commit again. Choose an indexed revision, filter by path and select a symbol or import. The line number opens the corresponding line at that exact GitHub commit.

For a reproducible run with both servers started, use a third PowerShell terminal.

```powershell
$base = 'http://127.0.0.1:3000/api/v1/public/indexes'
$headers = @{
    Origin = 'http://127.0.0.1:3000'
    'X-RepoMind-Local' = '1'
    'Idempotency-Key' = [guid]::NewGuid().ToString()
}
$body = @{
    repository = 'pallets/click'
    commit = '433aba86a63681012bf7173a8881d3aca0ecc9e8'
} | ConvertTo-Json
$job = Invoke-RestMethod -Method Post -Uri $base -Headers $headers -ContentType 'application/json' -Body $body
do {
    Start-Sleep -Seconds 2
    $run = (Invoke-RestMethod $base) | Where-Object id -eq $job.id
} while ($run.state -in 'queued','fetching','parsing')
$run | Select-Object repository, sha, state, total, reused, error
if ($run.state -ne 'ready') { throw 'Index unavailable. See the error above.' }
Invoke-RestMethod "$base/$($run.id)/files" | ForEach-Object { $_ } | Select-Object -First 5
```

Use the same idempotency key to replay a submission. Use a new one to retry a failed import. This mode is for trusted local development. Anyone with access to the local service can browse the public snapshots. Keep both servers bound to loopback and avoid forwarding their ports. See [indexer design and limits](docs/decisions/002-public-index.md).

## 2. Linux container stack

This alternative needs Docker Engine with the Compose plugin and Linux containers. On Windows use Docker Desktop with an operational Linux backend. Stop the native web server first to release port 3000. Compose exposes only the web port on loopback. The API connects to internal databases with no public database ports. Run the checks in a dedicated development project since they create test identities.

```powershell
Set-Location "$HOME\Downloads\RepoMind"
$ErrorActionPreference = 'Stop'
$PSNativeCommandUseErrorActionPreference = $true
docker version
docker compose version
.\scripts\Initialize.ps1
docker compose --profile checks config --quiet
docker compose up --build --detach --wait --wait-timeout 180
docker compose ps --all
docker compose --profile checks build verify
docker compose --profile checks run --rm verify
Invoke-RestMethod http://localhost:3000/api/v1/health/live
```

The migration container should exit successfully. The worker uses a Linux Celery process with a Redis broker. The verification container runs the backend suite, an isolated Qdrant lookup, a rolled-back Neo4j traversal and a Redis/Celery task with a receipt. Native pytest uses an in-memory Celery transport. The separate Windows broker check uses real Redis. Full Compose runtime verification remains pending.

```powershell
docker compose logs --tail 60 api worker migrate
docker compose --profile checks down
```

The shutdown command preserves volumes. Keep the generated `.env` paired with these volumes. Changing password variables alone will not rotate credentials inside an initialized database. Never use this development stack directly on the public internet.

## 3. GitHub App configuration

Local protocol tests work without a GitHub account. For the outstanding live check, configure a development GitHub App with read-only repository Contents access and required metadata only. Install it on a controlled selection of repositories. Register `http://localhost:3000/api/v1/auth/github/callback` as the callback URL. Put the client ID and secret in the root `.env` on the server, keep them out of Git and restart the API. No personal access token, GitHub App signing key or repository write permission is needed for this phase.

Use [GitHub's user authorization flow](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) and [installation endpoints](https://docs.github.com/en/rest/apps/installations) as the reference. Confirm login, access to a selected private repository, denial of an unselected repository, revocation and logout. The app uses the user's GitHub App grant on each metadata request. It does not persist a list of private repository names. Expired grants require signing in again.

| Environment name | Purpose |
| --- | --- |
| APP_ORIGIN | Public origin without trailing slash. HTTPS required outside localhost and 127.0.0.1. |
| GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET | Both blank for the unconfigured state, both set for GitHub OAuth. |
| SESSION_KEY | Random Fernet key for local grant and verifier encryption and signing CSRF tokens. Rotation invalidates active secrets. Use managed key storage before production. |
| POSTGRES_PASSWORD, APP_PASSWORD, GRAPH_PASSWORD | Independent local Compose credentials. Native PostgreSQL uses separate random credentials inside ignored `.local`. |
| MIGRATION_DATABASE_URL, DATABASE_URL | Constructed by the launcher or Compose. Administrative privileges belong only to bootstrap and migration commands. |
| API_ORIGIN | Build-time reverse proxy destination. Native default is loopback and the Docker build uses the internal API service. |
| REDIS_BROKER_URL, NEO4J_URI, QDRANT_URL | Worker broker and service verification addresses. The latter two default to Compose hostnames. |
| LOCAL_PUBLIC_INDEX | Disabled by default. The native API launcher enables this only for the local public explorer. |

## 4. Current HTTP surface

| Method and path | Purpose |
| --- | --- |
| GET /api/v1/health/live | Liveness and GitHub configuration flag |
| GET /internal/ready | Internal PostgreSQL role and RLS check |
| GET /api/v1/openapi.json | Generated route contract |
| GET /api/v1/auth/github/start | One-time state and S256 PKCE. Optional destination limited to / or /dashboard. |
| GET /api/v1/auth/github/callback | Exchange code, bind identity and rotate the session |
| GET /api/v1/me | Current personal workspace and CSRF token, or 401 |
| POST /api/v1/auth/logout | Validate Origin and X-CSRF-Token, delete session, expire cookie |
| GET /api/v1/github/installations | Page of readable installations for the current user |
| GET /api/v1/github/installations/{id}/repos | Page of permitted repository names, IDs and visibility |
| GET /api/v1/public/indexes | Latest 100 local jobs including progress, failures and published revisions |
| POST /api/v1/public/indexes | Submit owner/repo and optional commit with the headers shown above. Returns HTTP 202 and a job ID. |
| POST /api/v1/public/indexes/{job}/cancel | Cancel active import with the same local origin and application header |
| GET /api/v1/public/indexes/{job}/files | Published paths and symbol counts |
| GET /api/v1/public/indexes/{job}/files/{file_id} | Source, digest, SHA, byte and line ranges, imports and symbols |

## 5. Project map

- `apps/web` holds the App Router shell, themes, access view, query client, production Dockerfile and component tests.
- `apps/backend` holds request handlers, typed settings, the GitHub adapter, session management, PostgreSQL scope handling, migrations, worker configuration and integration tests.
- `services/inference` isolates the pinned CPU model compatibility check from the API environment.
- `evaluation` contains the frozen split, first 40 preliminary questions, source digests, rubric and validator.
- `scripts` and `compose.yaml` support native and container workflows. `.github/workflows/foundation.yml` defines CI. Model downloads in CI require manual workflow dispatch.

Never commit local credentials, database directories or model caches. There are no fabricated benchmark results. See the [phase ledger](docs/project-state.md) before starting another phase.
