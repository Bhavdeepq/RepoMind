# Decision 001 · Phase 1 boundaries

**Accepted for local development** · 25 December 2026

- One Next.js origin forwards only the versioned API namespace. Browser state comes from TanStack Query. Dialog and theme state are local. Defer editor workers, graph visualization and repository navigation until their supporting workflows exist.
- FastAPI uses short SQLAlchemy transactions, psycopg and Alembic. The migration role owns tables. The non-owner runtime role uses transaction-local identity and forced row policies on workspaces and memberships. OAuth state is consumed before the GitHub exchange. Session and browser binding values are stored as hashes. The session stores an encrypted, expiring GitHub user grant.
- Local HTTP is restricted to loopback. HTTPS uses Secure host-prefixed cookies. Origin and CSRF checks protect logout. Only a single active OAuth browser flow is supported. Production work includes independent key management, revocation events, proxy-aware throttling and broader access audits.
- The GitHub App supplies user access rights. No repository writes, imports, code execution or installation-wide credentials. A new authorization is required when a grant expires. Protocol fixtures are test-only.
- PostgreSQL is authoritative for personal identity. Redis, Neo4j and Qdrant are provisioned for service verification with no user code indexed. The Celery worker has no ingestion tasks in this phase.
- Linux containers remain the intended full integration environment. Windows development also supports project-local PostgreSQL. Native tests exercise a solo Celery worker and in-memory transport. The Docker suite must verify the real broker.
- Use the standalone Next.js lint plugin, TypeScript ESLint and React Hooks rules. Three dependencies of the aggregate preset excluded ESLint 10 in their declared peer ranges. The resulting pinned lock has no peer conflicts.
- Inference uses a separate Python environment, revision-pinned safetensors and local CPU execution. Check normalized embeddings in float32 even when the weights are bfloat16. A shape check cannot establish retrieval quality.
