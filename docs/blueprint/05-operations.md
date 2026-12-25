[RepoMind blueprint](../../BLUEPRINT.md) / 05

# Security, hosting and operations

## Security boundary

Treat repository text, paths, Git objects, comments, documentation, prompts, generated files and model responses as untrusted. Protect source, grant tokens, provider keys, account boundaries and spending authority independently. Security controls below are design requirements pending testing.

| Threat | Required control and failure behavior |
| --- | --- |
| OAuth substitution or session theft | Use GitHub App user authorization with a fixed callback, single-use browser-bound state, S256 PKCE and server-side code exchange. Verify stable user ID, rotate session ID and store only its digest. Use a host-only Secure, HttpOnly, SameSite=Lax cookie, CSRF token and Origin checks. Proposed session idle limit 8 hours, absolute limit 7 days. Require fresh authentication for keys and deletion. [GitHub authorization](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/generating-a-user-access-token-for-a-github-app) · [OWASP CSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Cross-Site_Request_Forgery_Prevention_Cheat_Sheet.html) |
| Overbroad repository access | Request selected repositories, read-only Contents and required metadata. Import public repos by canonical GitHub identity. Verify private access using the intersection of user and app permissions. A background fetch receives a repository-restricted installation token only after an authorized job. Never use installation possession alone to authorize a user. [App permissions](https://docs.github.com/en/apps/creating-github-apps/registering-a-github-app/choosing-permissions-for-a-github-app) · [Installation tokens](https://docs.github.com/en/apps/creating-github-apps/authenticating-with-a-github-app/authenticating-as-a-github-app-installation) |
| Stale access or forged events | Verify raw webhook bodies with the GitHub signature and a constant-time library comparison, deduplicate delivery IDs and re-read authoritative state. On suspension, uninstall, repository removal, transfer, visibility change or revoked grant, invalidate access epochs, stop streams and jobs, and reconcile. Recheck private access at session entry, before provider egress and at most every 60 seconds during active use. Deny when proof expires and GitHub cannot confirm. Revalidate public visibility too. The TTL is a residual exposure window. [GitHub webhooks](https://docs.github.com/en/webhooks/using-webhooks/validating-webhook-deliveries) |
| Cross-tenant disclosure | Derive workspace from the session. Enforce scoped foreign keys, PostgreSQL row-level security with a non-owner role without BYPASSRLS, forced policies where needed and transaction-local scope. Use a separate migration role. Fail closed without scope. Reauthorize projection hits, downloads, comparisons, conversations, evaluations and stream replays. [PostgreSQL row security](https://www.postgresql.org/docs/current/ddl-rowsecurity.html) |
| SSRF or credential forwarding | Accept only validated owner and name or a selected GitHub ID. Construct HTTPS endpoints internally. Disable redirects, custom proxies, Git rewrites and other protocols. Limit fetcher egress to GitHub hosts via a policy-enforcing proxy, validate destinations at connect time and block private, loopback, link-local and metadata destinations. Exclude user-configured model URLs. [OWASP SSRF guidance](https://cheatsheetseries.owasp.org/cheatsheets/Server_Side_Request_Forgery_Prevention_Cheat_Sheet.html) |
| Malicious repository or parser failure | Run a patched Git client with isolated config, empty hooks and templates, no credential persistence and no secrets in arguments or URLs. Use a short-lived credential helper. Fetch under a dedicated low-privilege account. Transfer bounded objects into a separate, network-disabled parser sandbox with no credentials, no host mounts, no Docker socket, read-only root, unprivileged user, resource limits and private temporary storage. Purge on success, failure or lease expiry. |
| Path or resource abuse | Reject traversal, ambiguous paths, NUL bytes, special file modes, unsupported encodings, archive expansion and unbounded input. Proposed pilot limits are 10,000 admitted files, 100 MiB decoded source, 1 MiB per file, 500 MiB fetch storage and 20 minutes per job. Enforce limits during transfer and decoding. Explain exclusions and refuse oversized builds before replacing a working index. |
| Leaked provider keys | Keep app signing keys and wrapping keys in a managed secret store. For BYOK, transmit once over TLS to an isolated backend route, encrypt with a per-secret data key using a maintained authenticated-encryption library, wrap via KMS and bind owner and provider as associated data. Decrypt only in the calling process. Rotate, revoke and audit without returning secrets. Disable BYOK if KMS is unavailable. [OWASP secrets management](https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html) |
| Prompt injection and data egress | Separate trusted instructions from labeled evidence. Ignore code-supplied directives. Scope tools in server code, enforce budgets and deny writes. Detect secrets before indexing and again before egress. Omit or line-preservingly redact affected spans, never infer original values. Local embeddings by default. External generation for private code requires explicit provider consent. A local-only policy blocks all hosted model calls including rewriting and judging. [OWASP agent security](https://cheatsheetseries.owasp.org/cheatsheets/AI_Agent_Security_Cheat_Sheet.html) |
| Unsafe display or export | Render source literally. Sanitize Markdown, disable raw HTML and remote images, use a restrictive CSP, local editor workers and validated link schemes. Deliver exports as attachments with safe names. Never evaluate imported config, install repository dependencies, run tests or auto-commit. |
| Cost or availability abuse | Start with per-user and per-IP limits, such as three imports per hour per user, one concurrent import per repository and ten analysis submissions per minute per user. Bound query length, traversal, queues, inference batch size and total cost. Apply backpressure before dispatch. Deny paid calls when budget state is unavailable. |

**Human control.** Connecting a private repository, changing its egress policy, spending on an evaluation, rotating secrets and deleting stored data are deliberate authenticated UI actions. Show the affected scope and budget before confirmation. Only the user can authorize these actions. Repository mutations and arbitrary code execution have no implementation path in this design. Any future execution feature requires a new threat model and approval.

**Revocation and deletion.** Tombstone access synchronously. Cancel work, remove event buffers, caches, vectors, graph nodes, generated content, source and credential links, then audit row counts. Expire backup copies under a declared schedule and replay deletion records before restoring access. Deletion cannot retract past external disclosures, so record provider retention terms at consent time. Never use private data for public evaluations.

## Deployment decision

Start with Linux Docker Compose on the developer machine. Add a single-host, invitation-only pilot after resource tests. One origin simplifies cookies and lets the gateway forward SSE directly to FastAPI. A paid single host has a single failure domain and requires backups. Do not represent it as a highly available production deployment. [Compose production guidance](https://docs.docker.com/compose/how-tos/production/)

Published price references checked 25 December 2026, USD. These are planning inputs, not measured requirements or a vendor commitment.

| Option | Published constraint | Decision |
| --- | --- | --- |
| Local Docker | Existing hardware, electricity and any hosted model calls still cost money. | Default for development. Profile CPU inference, peak memory and disk before renting a server. |
| DigitalOcean Basic regular | 8 GiB / 4 vCPU at $48 per month or 16 GiB / 8 vCPU at $96 per month. [Droplet pricing](https://www.digitalocean.com/pricing/droplets) | Start sizing with 16 GiB and concurrency one for indexing. Validate model memory and p95 before choosing. At 8 GiB, test a reduced profile or offload components. |
| Render Free | Web services sleep after 15 idle minutes, free PostgreSQL expires after 30 days, and free compute excludes background workers. [Free service limits](https://render.com/docs/free) | Unsuitable for durable background indexing. Paid web and worker instances remain an alternative. |
| Qdrant Cloud Free | Single node with 1 GB RAM and 4 GB disk. [Qdrant pricing](https://qdrant.tech/pricing/) | Prototype only. At 1,024 float32 dimensions, 100,000 raw vectors alone require about 391 MiB before indexes, payloads and duplicate generations. |
| Neo4j Aura Free | 200,000 nodes and 400,000 relationships. [Neo4j pricing](https://neo4j.com/pricing/) | Watch both ceilings while retaining generations. Use bounded datasets or self-host the pilot graph. |

Monthly total equals compute plus storage, backups, network, monitoring, KMS, managed services, model usage and evaluation. Set an explicit spending ceiling before enabling paid traffic. A separate Vercel frontend is optional after testing same-site cookies, CSRF, SSE and deployment costs. Move PostgreSQL to a managed service with point-in-time recovery first if availability requirements grow. Separate inference or add accelerator capacity only if measured queueing warrants it.

## Release runbook to implement

1. Provision a Linux host and DNS. Expose HTTPS only through the gateway, restrict administration to a trusted channel, attach encrypted persistent volumes and configure off-host backups. Use separate development and production GitHub Apps.
2. Register the exact HTTPS callback and webhook paths from the API contract. Subscribe to pushes and permission or installation changes. Store credentials separately from source control. Default to disabled external generation.
3. Build immutable images from locked dependencies in CI. Scan dependencies and images, record digests and verify model artifacts before loading. Do not allow remote model code. Run private networks for databases, broker and inference. Configure resource and egress controls independently for fetch and parse.
4. Restore-test a backup, apply backward-compatible migrations once, create scoped projection indexes and verify model revision and vector dimension. Start dependencies, API, workers, dispatcher and web behind readiness checks. Disable gateway buffering for streams.
5. Smoke-test login, a permitted public import, a private test-repository denial, exact citation round-trip, webhook replay, incremental refresh, cancellation, reconnect and deletion. Use only controlled repositories. Check that traces have no secrets or raw code.
6. Promote only with passing gates. On regression, stop dispatch, drain or quarantine incompatible jobs, revert application image digests and select the last compatible ready generation. Use expand-and-contract schema changes. Restore backups only through the tested recovery process.

### Configuration contract

| Group | Proposed names | Handling |
| --- | --- | --- |
| Origin and sessions | APP_ORIGIN, SESSION_SECRET_REF, SESSION_TTL_SECONDS, TRUSTED_PROXY_CIDRS | Exact origin, managed secret reference, bounded TTL and explicit proxy list |
| GitHub | GITHUB_APP_ID, GITHUB_CLIENT_ID, GITHUB_CLIENT_SECRET_REF, GITHUB_PRIVATE_KEY_REF, GITHUB_WEBHOOK_SECRET_REF | Backend only. Never serialize to Next.js client bundles. |
| Stores | DATABASE_URL, MIGRATION_DATABASE_URL, REDIS_BROKER_URL, REDIS_CACHE_URL, QDRANT_URL, QDRANT_KEY_REF, NEO4J_URI, NEO4J_AUTH_REF | Separate least-privilege credentials. Migration URL only in migration job. |
| Inference and policy | INFERENCE_URL, EMBEDDING_REVISION, RERANKER_REVISION, MODEL_CATALOG_PATH, KMS_KEY_ID, PROVIDER_SECRET_REFS, DEFAULT_EGRESS_POLICY, MONTHLY_CAP_USD | Internal TLS or private network, pinned artifacts, fail closed on invalid policy |
| Capacity | MAX_SOURCE_BYTES, MAX_FILES, MAX_BLOB_BYTES, FETCH_QUOTA_BYTES, JOB_TIMEOUT_SECONDS, HISTORY_TTL_DAYS | Validate at startup and display applicable limits |
| Observability | OTEL_EXPORTER_OTLP_ENDPOINT, LANGFUSE_BASE_URL, LANGFUSE_PUBLIC_KEY, LANGFUSE_SECRET_KEY_REF, TRACE_SAMPLE_RATE | Disabled until configured. Mask before export. |

## Monitoring and recovery

Propagate a trace ID from HTTP through the outbox and workers. Track queue age, heartbeats, attempts, skipped files, parse coverage, index lag, projection discrepancies, retrieval stage times, empty results, graph truncation, first evidence, first reviewed section, fallbacks, unknown charges and daily spend. Use low-cardinality labels. Keep source, filenames, prompts, raw model responses, access tokens and stack traces out of default logs.

Emit structured events to OpenTelemetry, then send only approved metadata to Langfuse. Test redaction with canaries. Export failure must not block reads. [OpenTelemetry sensitive data](https://opentelemetry.io/docs/security/handling-sensitive-data/) · [Langfuse masking](https://langfuse.com/docs/observability/features/masking)

Alert on stale leases, stuck publication, unexplained cross-scope hits, repeated authorization failures, budget anomalies and backup failures. Quarantine unexpected scope violations. Rebuild derived stores from PostgreSQL. Pilot recovery targets of 24 hours of possible data loss and four hours to restore are provisional until verified in a drill.
