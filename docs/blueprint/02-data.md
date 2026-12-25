[RepoMind blueprint](../../BLUEPRINT.md) / 02

# Data model and index lifecycle

**A commit identifies source. A generation identifies how that source was understood.** Rebuilding the same commit with a different grammar, ignore policy or embedding revision creates a separate generation. A conversation keeps the generation it started with. A comparison holds two explicit references within the same repository.

```mermaid
erDiagram
  USER ||--o{ MEMBERSHIP : holds
  WORKSPACE ||--o{ MEMBERSHIP : grants
  WORKSPACE ||--o{ REPOSITORY : owns
  INSTALLATION o|--o{ REPOSITORY : permits
  REPOSITORY ||--o{ SNAPSHOT : records
  SNAPSHOT ||--o{ GENERATION : indexes
  GENERATION ||--o{ FILE : lists
  BLOB ||--o{ FILE : supplies
  FILE ||--o{ SYMBOL : declares
  FILE ||--o{ CHUNK : spans
  SYMBOL o|--o{ CHUNK : anchors
  GENERATION ||--o{ EDGE : resolves
  GENERATION ||--o{ THREAD : pins
  THREAD ||--o{ MESSAGE : contains
  THREAD ||--o{ RUN : requests
  RUN ||--o{ CITATION : supports
  CHUNK ||--o{ CITATION : locates
  RUN ||--o{ MODEL_CALL : incurs
  RUN ||--o{ ARTIFACT : produces
  EVAL_RUN ||--o{ EVAL_CASE : measures
  EVAL_CASE ||--o{ RUN : invokes
```

## Relational schema

Logical design, prior to migrations. Unless a composite key is specified, use UUID primary key `id`, creation time and update time in UTC. Names ending in `_id` are foreign keys except external GitHub, provider and trace identifiers. Use timezone-aware timestamps, bigint counters, decimal currency, bounded text, byte arrays for ciphertext and hashes, constrained enums and schema-validated JSONB for variable payloads. A question mark denotes an optional field.

Every workspace-owned row carries `workspace_id`. Every source-derived row also carries `repo_id` and, where applicable, `generation_id`. Composite unique keys on parents support matching composite foreign keys on children. Cross-generation references for a diff or citation use explicit scoped target keys. Reject cross-workspace and cross-repository links at the database boundary.

### Identity and import

| Relation | Essential fields | Constraint or purpose |
| --- | --- | --- |
| users | github_user_id, login, avatar_url, status | Unique stable GitHub ID. Login can change. |
| workspaces / memberships | owner_id, name, policy_version, retention_days / workspace_id, user_id, role | Unique member pair. One owner in pilot. Membership alone conveys no GitHub access. |
| sessions | user_id, token_hash, csrf_hash, expires_at, revoked_at?, last_seen_at | Unique opaque-token digest, indexed expiry. |
| oauth_states | state_hash, browser_binding, verifier_ciphertext, return_path, expires_at, consumed_at? | Single use, fixed local return paths. |
| credentials | owner_id, kind, provider, ciphertext, nonce, wrapped_key, key_version, expires_at?, revoked_at? | Encrypted GitHub grants and user provider secrets. No plaintext read API. |
| installations | github_installation_id, account_id, status, permissions, checked_at | Unique workspace and installation. Private access only after verification. |
| repositories | github_repo_id, installation_id?, owner, name, visibility, tracked_ref, active_generation_id?, desired_revision, access_epoch, status | Unique workspace and GitHub repo. Composite active pointer must reference this repo. |
| repository_access | repo_id, user_id, grant_status, checked_at, epoch, last_opened_at | Unique repo and user. Useful for recents and invalidation. Never definitive proof of current access. |
| webhook_receipts | delivery_id, event, payload_digest, received_at, handled_at? | Global unique delivery ID. Do not retain raw event bodies. |

### Versioned source, graph and jobs

| Relation | Essential fields | Constraint or purpose |
| --- | --- | --- |
| snapshots | repo_id, commit_oid, tree_oid, parent_oids, authored_at, observed_ref | Unique repository and full commit OID. Refs may move. |
| generations | snapshot_id, pipeline_digest, build_attempt, state, coverage, manifest_digest, published_at?, expires_at? | Unique snapshot, digest and attempt. Only validated generations readable. |
| blobs | repo_id, content_digest, compressed_bytes, byte_size, encoding, line_offsets | Unique repo and digest. Encrypt source at rest. Offsets refer to original bytes, before display normalization. |
| files | generation_id, path, blob_id?, git_oid, language, mode, line_count, parse_status, skip_reason? | Unique generation and case-sensitive path. Exclusions record reason only where safe. |
| symbols | file_id, parent_symbol_id?, kind, qualified_name, signature, start_byte, end_byte, start_line, end_line, signature_digest | File and byte range plus kind disambiguate overloads. Stable matching hints never replace the scoped ID. |
| chunks | file_id, symbol_id?, ordinal, start_byte, end_byte, start_line, end_line, token_count, content_digest, context_digest, embedding_key | Unique file and ordinal. Text assembled from source bytes. No synthetic text in cited spans. |
| corpus_stats / terms / postings | generation_id, document_count, avg_length / generation_id, term, document_frequency / term_id, chunk_id, term_frequency, document_length | One corpus per generation, unique term per corpus and posting per term and chunk. Immutable BM25 statistics. |
| entities | generation_id, kind, file_id?, symbol_id?, module_path?, external_name? | Typed graph node, exactly one matching reference or name. Unique per referenced entity in generation. |
| edges | from_entity_id, to_entity_id, kind, evidence_file_id, start_line, end_line, resolution, resolver_version | Both endpoints and evidence in same generation. Unique typed pair and call site. |
| unresolved_refs | file_id, enclosing_symbol_id?, name, kind, line, reason, candidates | Static analysis gaps, no invented target. |
| jobs | kind, requested_by, repo_id?, generation_id?, desired_revision?, state, stage, counts, attempt, lease_until?, cancel_requested, safe_error?, heartbeat_at | Partial uniqueness for identical active work. Durable progress and retry source. |
| outbox / idempotency | topic, aggregate_id, payload_ids, available_at, dispatched_at? / actor_id, operation, key_hash, body_hash, response_ref, expires_at | At-least-once delivery with unique caller and operation keys. |
| projection_checks | generation_id, component, expected_count, actual_count, digest, state, verified_at | Unique generation and component. Verify IDs and dimensions as well as counts. |

### Conversations, policy and evaluation

| Relation | Essential fields | Constraint or purpose |
| --- | --- | --- |
| threads / messages | owner_id, generation_id, title, archived_at? / thread_id, ordinal, role, encrypted_content, run_id?, status | Private to the creator. Unique thread sequence. Store approved outputs and user text, never hidden model reasoning. |
| runs | thread_id, input_message_id, task, base_generation_id?, filters, route_decision, config_digest, state, deadline, trace_id, terminal_sequence?, eval_case_id? | One active run per thread. Fresh run for retries. Bind optional comparison base to same repo. |
| retrieval_hits | run_id, chunk_id, stage, rank, score?, path_edge_ids, prompt_ordinal? | Reconstruct selected context. Only IDs and ranks unless the owner explicitly enables additional evaluation capture. |
| citations | run_id, claim_ordinal, target_generation_id, chunk_id, start_line, end_line, evidence_digest, validation | Target belongs to the run head or allowed base. Unique claim and source range. |
| artifacts | run_id, kind, filename, media_type, encrypted_body, digest, expires_at | Immutable downloadable Markdown or test source, tied to run evidence. |
| model_catalog / prices | provider, model_id, revision, capabilities, limits, enabled / model_id, effective_at, input_rate, cached_rate?, output_rate, unit, currency | Unique provider revision and dated price schedule. Public catalog excludes credentials. |
| routing_policies | owner_id, task, allowed_models, preferred_model?, fallback_opt_in, privacy_mode, budget_id, version | Workspace restrictions override relaxed user preferences. |
| budgets / reservations | owner_id, period, currency, ceiling, spent, reserved / budget_id, run_id, amount, state, expires_at | Atomically reserve capacity before work and reconcile on completion. |
| model_calls | run_id?, job_id?, purpose, provider, model_revision, request_id?, attempt, input_tokens?, cached_tokens?, output_tokens?, price_id?, estimated_cost?, status, latency_ms | One row per attempt, including failed or fallback calls. Preserve unknown values. |
| datasets / questions | version, manifest_digest, license, split_policy / dataset_id, snapshot_id, base_snapshot_id?, task, prompt, split, answerability, reference_claims, rubric | Immutable release, scoped access. No private samples in public datasets. |
| gold_spans | question_id, snapshot_id, path, start_line, end_line, relevance_grade, evidence_group, adjudication | Independent of a particular chunker. Allow equivalent sources. |
| dataset_snapshots | dataset_id, repo_id, snapshot_id, role, split | Validate dataset access and split membership, including comparison bases. A dataset can span repositories in the same workspace. |
| eval_runs / eval_cases | dataset_id, variants, config_digest, environment, seed, status, job_id / eval_run_id, question_id, variant, repetition, metrics, judgment, failure? | Unique run, question, variant and repetition. Record timeouts and partial runs. |
| audit_events | actor_id?, action, target_type, target_ref, outcome, trace_id, occurred_at | Restricted append-only metadata, no source or token payloads. |

**Access paths.** Index scoped files by path prefix, symbols by name and location, postings by term and chunk, edges by each endpoint and kind, messages by thread and ordinal, jobs by state and lease, and usage by workspace and time. Add partial indexes for undispatched work. Inspect plans on skewed, common identifiers before optimizing. Use checks for positive lines, valid byte intervals, nonnegative usage and allowed transitions.

## Projection contracts

- **Qdrant** — collection per embedding revision and dimension, cosine similarity on normalized vectors. Deterministic point ID per generation and chunk. Index payload keys for workspace, repository, generation, language, path segments, kind and test role. Store IDs and minimal metadata. Require scope filters before search and recheck returned IDs in SQL. Never mix embeddings from two incompatible spaces. [Qdrant multitenancy](https://qdrant.tech/documentation/manage-data/multitenancy/)
- **Neo4j** — one common Entity label plus a typed label. Include scoped immutable IDs on nodes and relationships. Unique node key, lookup indexes on scope and qualified name. Store relationship evidence IDs alongside direction and resolution. Rehydrate source from PostgreSQL. Rebuild either projection from canonical facts without another clone when retained data permits.
- **Redis** — broker with non-evicting policy, separately bounded cache and event streams with TTLs. Keys include scope, access epoch, generation and policy revision. No raw source cache across users. Broker payloads contain references only. Job status and final answers survive Redis loss.

## Publication, concurrency and retention

1. Resolve a ref to a full OID. Increment the repository's desired revision for a new tracked-head request. Explicit historical builds never move the tracked pointer. Deduplicate identical active jobs.
2. Move the job through queued → fetching → parsing → projecting → verifying → succeeded. Failure, cancellation and supersession are distinct terminal outcomes. Workers renew a lease. A reconciler requeues abandoned work with a bounded retry count.
3. Stage a fresh generation. Populate entries deterministically. Only the current lease holder may commit stage completion. Recheck repository access and cancellation between stages.
4. Verify manifest digests, eligible chunk IDs, vector dimensions, scoped graph endpoints, skip counts and sample round-trips. Unexpected omissions fail publication. Intentional exclusions and partial parses are visible coverage metadata.
5. Lock the repository row. Mark the generation ready and publish the active pointer in the same transaction only if the desired revision and access epoch still match. An older, slow job cannot replace a newer head. Unpublished projections are invisible and swept on failure.
6. Proposed defaults keep the current generation, one previous generation and explicitly pinned history for up to 30 days with visible expiry. Expired citations say “Source expired”. Never redirect them to newer code. Deleting a repo or losing authorization immediately blocks reads, aborts work and schedules scoped purge across all stores. Remove orphan blobs after references are gone. Retain only permitted, source-free billing and audit records.
