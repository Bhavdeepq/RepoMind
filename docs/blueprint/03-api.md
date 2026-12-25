[RepoMind blueprint](../../BLUEPRINT.md) / 03

# HTTP and event contracts

These are proposed contracts. FastAPI will generate OpenAPI and typed client bindings after approval. Browser traffic uses same-origin `/api/v1`. Only login, callback, minimal liveness and signed webhooks permit requests without a session. The readiness probe is internal. No client-supplied tenant ID grants access.

## Common rules

- All resources use opaque IDs. `R` means `/repos/{repoId}` and `G` means `R/generations/{generationId}`. Nested routes must prove parent ownership. Fields shown with a question mark are optional. GET inputs are query fields, other inputs are JSON unless specified. Collections support a stable opaque cursor and a default limit of 30, maximum 100. List responses carry items and next cursor.
- GET returns 200, creation returns 201, accepted work returns 202 plus resource ID and status location, deletion without background work returns 204. Require an idempotency key for imports, indexing, runs and evaluations. Replay the original reference for matching payloads within 24 hours. Reject reuse with a different body.
- Return problem details with status, stable code, safe detail, request ID and optional field errors. Use 401 for expired login, 403 for policy denial, 404 for inaccessible or unknown private resources, 409 for conflicting jobs or versions, 410 for expired authorized history, 413 for excess size, 422 for invalid fields, 429 with Retry-After for quotas and 503 for dependency failures. Never expose credential or provider error bodies.
- Authentication uses a server session cookie plus CSRF tokens and Origin validation for browser mutations. Every source-bearing response is private and non-cacheable. Read-only POST queries also require CSRF validation. Validate file and line references against the generation. Positions are one-based, inclusive lines with exclusive ending byte offsets.

## Identity, repositories and jobs

| Method and path | Input → output |
| --- | --- |
| GET /auth/github/start | Local return destination → 302 GitHub authorization, state and PKCE bound to browser |
| GET /auth/github/callback | Code and single-use state → session rotation and 303 to approved local route |
| GET /me · POST /auth/logout | Identity, workspace, CSRF token, permissions and preferences · revoke current session |
| GET /github/installations · GET /github/installations/{id}/repos | Authorized installations and selection link · paginated intersected repo list |
| POST /github/webhook | Raw GitHub event and signature headers → 202 for verified, deduplicated delivery |
| GET /repos · POST /repos | Optional status, sort and search → recents, latest generation and coverage · owner, name, installationId?, ref? → repo ID and index job |
| GET R · PATCH R | Metadata, languages, tracked ref, capabilities, counts and recent jobs · trackedRef or retention change, policy version precondition |
| DELETE R | Confirmation bound to repository and version → immediate access tombstone and purge job |
| GET R/refs · GET R/commits | Remote branches and tags · ref and cursor → GitHub commit OIDs, dates and indexed state |
| POST R/index | Mode refresh, historical or rebuild, ref or full OID, expectedRevision? → immutable target and job or existing ready generation |
| GET R/generations · GET G | Readable versions · commit, pipeline revision, coverage, status, exclusions and expiry |
| GET R/jobs · GET /jobs/{id} | Repo history · authorized progress, stage, totals, heartbeat and safe failure code |
| POST /jobs/{id}/cancel · POST /jobs/{id}/retry | Request cooperative cancellation · create a new attempt for recoverable failure after access check |
| GET /jobs/{id}/events | Progress stream with final status link. Poll job status when event history has expired. |

## Source and relationships

| Method and path | Input → output |
| --- | --- |
| GET G/tree | Directory ID or root, cursor → immediate children, language, byte size and exclusion status |
| GET G/files/{id} | Optional startLine and endLine, maximum 2,000 lines per page → path, OID, total lines, range, text, completeness and redactions |
| GET G/symbols · GET G/symbols/{id} | File, name prefix, kind → outline and definitions · declaration, parent, signature and location |
| POST G/search | Query up to 4,000 characters, mode lexical, dense or hybrid, path prefix, language, kind, tests flag, topK 1–50 → ranked source spans, matched channels, degradation and timings |
| GET G/architecture | Root module?, depth? → module aggregates, entry evidence, import counts, coverage and truncation |
| POST G/graph | Root entity, relation allowlist, in/out/both, one or two hops, node limit up to 150 → typed nodes, directed edges, evidence, resolution and unresolved counts |
| POST G/trace | Start entity, optional destination, direction, depth up to four → capped ordered paths with supporting sites and termination reason |
| POST G/impact | File or symbol, depth up to three, includeTests → direct and indirect callers, importing modules, candidate tests, reasons and unknowns |
| POST R/compare | Base and head generation IDs, path filter?, cursor → changed files, rename confidence, symbol deltas, coverage and hunk IDs |
| GET R/compare/hunks/{id} | Base and head IDs bound to hunk → old and new line intervals and bounded text. Reject a hunk outside the authorized pair. |

A source reference contains repository ID, generation ID, full commit OID, file ID, path, optional symbol ID, line interval, evidence ID and digest. Clients open a file ID with matching generation. Source content is escaped as plain text. Diff endpoints distinguish skipped, binary and genuinely deleted files.

## Interactive analysis and exports

| Method and path | Input → output |
| --- | --- |
| POST G/threads · GET G/threads | Optional title → private pinned thread · caller's conversations on this generation |
| GET /threads/{id}/messages · DELETE /threads/{id} | Paged messages, run state and citations · revoke access and purge conversation and artifacts |
| POST /threads/{id}/runs | Task, prompt, selected source IDs?, model preference?, output type?, baseGenerationId?, filters? → run ID, pinned generation, stream and status locations |
| GET /runs/{id} | State, approved answer sections, citations, artifact IDs, model attempts, warnings, usage and final event sequence |
| GET /runs/{id}/events · POST /runs/{id}/cancel | Resumable SSE · best-effort cancellation, preserve already-incurred usage |
| GET /runs/{id}/evidence | Authorized ranked evidence, graph paths, filters and retrieval stages, excluding internal prompts and private reasoning |
| GET /artifacts/{id} · GET /artifacts/{id}/download | Preview, provenance and verification status · attachment with safe filename and explicit content type |
| DELETE /artifacts/{id} | Remove generated content and revoke download |

**Run validation.** Simple and complex questions, architecture, debugging, documentation, code review and test generation use one lifecycle. Automatic mode selects a task. Debug accepts redacted frames and problem text. Review requires a base generation. Documentation accepts README, API, module, function, architecture or dependencies. Tests require a symbol or explicitly selected file. Limit prompt plus stack trace to 32 KiB, selected spans to 12 and active interactive runs to one per thread. No endpoint executes a result.

**Streaming.** A mutation creates a run exactly once for the supplied idempotency key. The client then opens a cookie-authenticated GET stream. This permits reconnection without repeating a billable generation. Use `text/event-stream`, unbuffered proxy delivery, a 15-second heartbeat and monotonic per-run IDs. [SSE event framing and IDs](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events)

| Event | Payload and client behavior |
| --- | --- |
| accepted, stage | Run, commit, sequence and short public stage label. Do not stream private reasoning. |
| evidence | Validated source references. Show these while composing. |
| section | Ordered, reviewed paragraph or code block, claim IDs and citation IDs. Render atomically. |
| warning, usage | Partial graph, insufficient evidence, route change, model usage and whether cost is estimated. |
| completed, failed, cancelled | Exactly one durable terminal state, final sequence and status URL. Close the stream. |

Keep a short encrypted or memory-only replay buffer for 15 minutes. Resume after Last-Event-ID, discard duplicate sequences and fall back to a status snapshot when the cursor is too old. Reauthorize before replay and on policy changes. Persist approved content before announcing it. Closing a tab detaches the consumer. Explicit Stop cancels the run. If a provider fails after a published section, mark partial output and offer a fresh run without splicing model answers.

## Configuration, budgets and experiments

| Method and path | Input → output |
| --- | --- |
| GET /models · GET /settings/routing | Policy-eligible model IDs, capability limits and price status · per-task preferences, privacy and fallback |
| PUT /settings/routing | Version, per-task allowed and preferred IDs, budget policy and egress consent → validated new revision |
| POST /credentials · GET /credentials | Provider and write-only secret over TLS → credential ID · masked labels, state and last rotation only |
| PUT /credentials/{id} · DELETE /credentials/{id} | Replace secret after recent authentication · revoke and invalidate cached handles |
| GET /usage · PUT /settings/budget | Date range, repo?, model?, task? → attempts, tokens, spending and unknowns · currency, cap and period → new limit |
| GET /datasets · GET /evaluations | Accessible immutable dataset manifests · experiment history and states |
| POST /evaluations | Authorized evaluator, dataset version, variants, split, repeats, judge configuration and maximum spend → evaluation ID and job |
| GET /evaluations/{id} · GET /evaluations/{id}/cases | Aggregate metrics, intervals and manifest · per-question evidence, judgments, failures and cost |
| GET /evaluations/{id}/export | Authorized JSONL or spreadsheet-safe CSV, source-free by default |
| GET /health/live · GET /health/ready | Public minimal liveness · internal dependency and migration readiness |

**Contract acceptance path.** Import → wait for successful job → open ready generation → find symbol → inspect callers → create thread → submit impact question → reconnect during response → open cited lines → index a second commit → compare → reopen the original citation. Repeat with an unauthorized second user, expired grant, duplicate submission and stale generation.
