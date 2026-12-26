# 002 · Public indexing on the local development machine

**Status** — Implemented for local evaluation during Phase 2. The GitHub App and Linux integration gates remain open.

## Objective

Explore code at a reproducible commit without installing repository dependencies or running repository code. Keep public snapshots separate from signed-in workspaces. The [PowerShell walkthrough](../../README.md#index-a-public-repository) uses the native API and web launcher.

## Implementation

| Location | Responsibility |
| --- | --- |
| `scripts/Local.ps1`, `apps/backend/src/repomind/api/public.py` | Enable endpoints only in the native launcher. Require a loopback client and host, check cross-site headers and restrict POST requests to the local UI origin with an application header. |
| `ingest/github.py` | Accept a GitHub owner and repository name, optionally a full SHA. Resolve anonymous public metadata and commit through HTTPS, then fetch a codeload snapshot. Reject redirects and unexpected identities. |
| `ingest/archive.py` | Check the archive commit marker and layout. Inspect regular files in memory. Apply pathspec ignore rules and conservative exclusions for generated, dependency, binary, sensitive and unsupported files. |
| `parsing/structure.py`, `parsing/runner.py` | Run pinned Tree-sitter Python, JavaScript and TypeScript grammars including JSX and TSX. Use text chunks for other supported files. Mark syntax errors as partial. Record zero-based half-open UTF-8 byte offsets and one-based inclusive lines. Prefer declaration and statement boundaries near 1,600 bytes. Long lines can exceed that target. |
| `ingest/index.py`, `apps/backend/migrations/versions/002_public_indexes.py` | Store jobs, source text and analysis JSON in PostgreSQL with a separate RLS policy. Reuse the latest successful matching repository ID, name and parser version when path and SHA-256 agree. Publish an immutable set of file rows and ready status in a single transaction. |
| `apps/web/src/features/explorer`, `apps/web/scripts/editor.mjs` | Poll job progress using TanStack Query. Bundle Monaco and its worker with esbuild, filter files and show the original source, symbols, imports and commit-specific GitHub links. |
| `apps/backend/tests/test_index.py`, `apps/web/tests/explorer.test.tsx` | Test exclusions, commit and path validation, Unicode, source reconstruction, non-execution, parsing, job lifecycle, revision isolation, retry and line navigation. |

Backend module paths above are relative to `apps/backend/src/repomind`. The Python and web lockfiles pin the new packages. The native launcher installs both sets during verification.

## Operating limits and trade-offs

- A snapshot avoids a local Git checkout. Archive export rules can omit tracked files. Submodules, LFS objects, history and rename tracking are outside this implementation. A refresh downloads a full snapshot even when it reuses every parse.
- Allow up to 32 MiB compressed, 96 MiB expanded and 12,000 entries. Skip individual files over 1 MiB or 30,000 newline characters. The sensitive-file filters are heuristic. A nested ignore rule cannot re-include a path excluded by an ancestor.
- Up to two jobs can run concurrently, one per repository. The parser runs in a separate interpreter with a restricted environment and a 25-second timeout per batch of up to 64 files. It lacks OS-enforced network and memory isolation. Use trusted public projects locally.
- The API runs background jobs in its own process. Cancelling prevents publication. An interrupted job is marked failed after five minutes without a heartbeat when history is read or a new request arrives. Retry with a new key. The Redis delivery probe verifies broker integration separately.
- Each successful run stores a complete copy of source and analysis in the local database. The UI lists the latest 100 jobs and collapses duplicate commit choices. There is no retention policy yet. Access is shared on the local machine. Do not enable this mode in hosted deployments.

## Remaining Phase 2 work

Add durable task dispatch and recovery, resource and egress isolation, storage retention and deletion, Git tree completeness checks and authenticated workspace access before expanding beyond local public testing. Keep private imports disabled until the live authorization checks pass. Semantic retrieval belongs to Phase 3.
