# RepoMind | Technical blueprint

**Decision draft 01 · 25 December 2026 · Awaiting approval**

RepoMind should be able to answer “What breaks if I change this function?” with a short list of callers, the exact call sites, tests worth reviewing and a clear account of what it could not resolve. That is the design test for the entire system. A developer must be able to inspect the evidence even with every language model turned off.

**Recommendation** — build a modular FastAPI application with independent workers, one Next.js client and immutable indexes tied to Git commits. Launch a read-only, single-user-per-workspace pilot for Python, TypeScript, TSX, JavaScript and JSX. Use one data model for chat, diagrams, debugging, comparisons and generation. Evaluate retrieval before routing more tasks through models.

## Review guide

| Design question | Specification |
| --- | --- |
| What runs where, and why? | This document, including the system diagram and compatibility decisions |
| What will the developer see and where will code live? | [Product surfaces and full proposed source tree](docs/blueprint/01-product-and-layout.md) |
| What gets stored, published, versioned and deleted? | [Data model and index lifecycle](docs/blueprint/02-data.md) |
| What can a client request and stream? | [HTTP contracts, workflows and event protocol](docs/blueprint/03-api.md) |
| How does an answer become traceable? | [Indexing, retrieval, GraphRAG, LangGraph and model routing](docs/blueprint/04-intelligence.md) |
| What keeps private source private, and what will hosting cost? | [Threat model, deployment and operations](docs/blueprint/05-operations.md) |
| How do we prove progress in six weeks? | [Evaluation design, test matrix, roadmap and status](docs/blueprint/06-validation-and-delivery.md) |

## 1. System boundaries

```mermaid
flowchart TB
  Browser["Browser · explorer / Monaco / graph / chat"]
  Edge["TLS gateway · one origin"]
  Web["Next.js App Router"]
  API["FastAPI · policy / source / search / SSE"]
  GH["GitHub · OAuth / installations / webhooks / Git"]
  DB[("PostgreSQL · identity, snapshots, evidence, jobs, usage")]
  Queue[("Redis · broker, rate limits, expiring events")]
  Worker["Celery · import / index / cleanup / evaluation"]
  Fetch["Isolated Git fetch and offline parser jobs"]
  Proj[("Qdrant vectors and Neo4j graph")]
  Run["Interactive worker · LangGraph and retrieval"]
  ML["Private inference · embed and rerank"]
  Router["Policy router · LiteLLM adapters"]
  Providers["Approved LLM endpoints"]
  Obs["OpenTelemetry collector / masked Langfuse traces"]
  Browser --> Edge
  Edge --> Web
  Edge -->|"/api and streams"| API
  GH <-->|"identity and events"| API
  API <--> DB
  DB -->|"outbox dispatcher"| Queue
  Queue --> Worker
  Queue --> Run
  Worker --> Fetch
  Fetch -->|"fetch only"| GH
  Worker --> DB
  Worker --> Proj
  Worker --> ML
  API --> Proj
  API --> ML
  Run --> DB
  Run --> Proj
  Run --> ML
  Run --> Router --> Providers
  Run -->|"events"| Queue --> API
  API -.-> Obs
  Worker -.-> Obs
  Run -.-> Obs
```

The diagram shows logical responsibilities. The API and both worker types share one backend package and migrations. The outbox dispatcher is a small scheduled process. A separate inference process loads model weights once, avoiding a copy per web or Celery process. Only the gateway is public. GitHub, hosted model providers and optional hosted telemetry sit outside the deployment trust boundary.

**Write path.** An authenticated import resolves a GitHub repository ID, ref and commit. A transaction creates an index job and an outbox record. Workers fetch bounded Git objects, parse offline, prepare source spans, postings, vectors and edges, verify the new generation, then change a single PostgreSQL pointer. A failed refresh leaves the previous generation readable.

**Read path.** An access check resolves the caller, workspace, repository and readable generation. All searches, graph traversals and source reads carry that scope. A conversation stays pinned to its generation. The reviewer validates claims against retrieved spans, then the stream emits cited sections. A citation opens the same stored file and lines, even when the default branch advances.

**Degraded operation.** Source, navigation and BM25 work without models. If a vector or graph service fails, label the missing evidence and permit lexical answers only where justified. A failed graph traversal cannot support a claim that there are no callers. Without an approved generator, show ranked evidence and deterministic analysis. Do not invent prose, cost or graph coverage. An authorization failure always closes access.

## 2. Decisions and trade-offs

| Area | Chosen design | Reason and reconsideration trigger |
| --- | --- | --- |
| Application | Next.js App Router, React, strict TypeScript and FastAPI REST with SSE | Server-render marketing and documentation. Keep the interactive workspace client-side and isolate expensive analysis from request lifetimes. One API owns all authorization. |
| UI | Tailwind CSS 4, shadcn/ui, Lucide, Motion, Monaco, React Flow, TanStack Query, Zustand | Accessible primitives with local styling. Lazy-load editor and graph. Query owns server data, Zustand owns panel state. Keep graph tables as an accessible alternative. |
| Backend | Python 3.12, FastAPI, Pydantic 2, SQLAlchemy 2, psycopg, Alembic | Share validation across HTTP, tasks and model tools. Use short transactions and an OpenAPI-generated client. Avoid a second API in Next.js. |
| System of record | PostgreSQL, including compressed source blobs and exact BM25 postings for the pilot | Atomic publication, auditable evidence and per-generation corpus statistics. Move large blobs to encrypted object storage or lexical search to a dedicated engine only after profiling. PostgreSQL full-text rank alone would change the BM25 experiment. |
| Retrieval | Tree-sitter grammars, local Qwen3 embeddings, Qdrant, BGE cross-encoder, optional graph expansion via Neo4j | Test lexical, semantic, reranked and graph results independently. Store graph facts in SQL for rebuilds. Keep Neo4j for measured traversal value and interactive lineage. A recursive SQL baseline can challenge the extra service. |
| Jobs and cache | Celery with Redis, persistent job ledger and outbox in PostgreSQL | Reuse Python extraction code and bound concurrency by queue. Assume duplicated tasks. Separate durable broker policy from evictable cache data. |
| Reasoning | Deterministic tools, LangGraph conditional workflows, LiteLLM behind a policy layer | Reserve model planning for ambiguity. One provider adapter interface keeps evaluation comparable. Avoid adding a general agent framework or autonomous writer. |
| Quality and telemetry | pytest, Playwright, Vitest, custom ranking metrics, separate Ragas environment, OpenTelemetry and Langfuse | Distinguish measured retrieval quality, judged answer quality and production health. Keep heavy evaluation dependencies out of serving. |
| Delivery | Monorepo, Docker Compose, Linux containers, GitHub Actions, same-origin gateway | One reproducible local topology. Skip Kubernetes, Kafka, GraphQL and separate services per agent until there is operational evidence to justify them. |

### Compatibility check and release policy

The checks below establish **declared compatibility** for the named components. Full dependency resolution, installation and production builds remain Phase 1 gates.

- The npm snapshot for Next.js 16.5.3 accepts React 19 and Node 20.9 or higher. Choose a patched 16.x release, matching React and React DOM 19.x, Node 24 LTS and stable TypeScript supported by that release. shadcn/ui documents React 19 with Tailwind 4. [Next metadata](https://registry.npmjs.org/next/latest) · [App Router requirements](https://nextjs.org/docs/app/getting-started/installation) · [Node releases](https://nodejs.org/en/about/previous-releases) · [shadcn/ui](https://ui.shadcn.com/docs/tailwind-v4)
- React 19 falls inside the upstream peer ranges checked for [React Flow](https://raw.githubusercontent.com/xyflow/xyflow/main/packages/react/package.json), [Monaco React](https://raw.githubusercontent.com/suren-atoyan/monaco-react/master/package.json), [Motion](https://raw.githubusercontent.com/motiondivision/motion/main/packages/motion/package.json), [TanStack Query](https://raw.githubusercontent.com/TanStack/query/main/packages/react-query/package.json) and [Zustand](https://raw.githubusercontent.com/pmndrs/zustand/main/package.json). Upstream manifests can differ from published packages. Test editor workers, hydration and graph layout in a production build.
- Python 3.12 falls within the documented ranges for [FastAPI and Pydantic](https://raw.githubusercontent.com/fastapi/fastapi/master/pyproject.toml), [LangGraph](https://pypi.org/project/langgraph/), [Tree-sitter](https://pypi.org/project/tree-sitter/), [Neo4j driver](https://github.com/neo4j/neo4j-python-driver) and [Celery](https://docs.celeryq.dev/en/stable/getting-started/introduction.html). Use Docker Desktop with Linux containers on Windows because Celery does not support native Windows.
- Keep service, ML and [Ragas](https://pypi.org/project/ragas/) dependency locks separate. During implementation, resolve current non-prerelease, non-yanked packages, verify published peers and advisories, pin image digests, grammar ABIs and model revisions, then cold-install from locks in Linux CI. Smoke-test SQL migrations and RLS, Redis delivery, Qdrant filtering, Neo4j traversal, parser fixtures, embedding dimension, LiteLLM streaming and evaluation imports. Never bypass a peer conflict to force a green install.

## 3. Scope for approval

**Six-week target** — one full-time experienced engineer, a pilot deployment, access to a GitHub App and one approved model account, and reviewer time for the evaluation set. Ship an end-to-end vertical slice by week 3. Reserve week 6 for reproducibility and release decisions. A four-week cut stops at verified retrieval, chat and graph analysis. It leaves the writer workflows, full comparison study and deployment hardening open.

**Deliberately bounded** — one personal workspace per user initially, no automatic repository changes, no executing tests or builds from imported code, and no promise of complete runtime call graphs. Additional grammars, collaboration, enterprise tenancy, large-monorepo tuning and high availability require their own acceptance evidence. The data model admits those extensions.

### Highest engineering risks

| Risk | Early test | Decision if the test fails |
| --- | --- | --- |
| A model, worker or database exceeds the pilot host's memory | Profile a cold import while serving an interactive search in weeks 1–3. | Serialize heavy jobs, reduce model batch size or isolate inference before accepting larger imports. |
| Good retrieval still produces unsupported prose | Audit claim-level citations and include deliberately unanswerable questions. | Return a narrower evidence-only result. Block release on invalid source links. |
| Multi-store version drift | Interrupt projection writes and race an older job against a newer head. | Prevent publication, rebuild the failed projection and retain the previous head. |
| Static links mislead impact analysis | Compare direct callers and missing dynamic links against manually labeled paths. | Reduce the supported resolution rules and surface unresolved sites. |
| Evaluation becomes a last-week bottleneck | Track adjudicated items and reviewer availability every week. | Extend the study and publish its actual coverage. Never fill gaps with assumed scores. |

**Status** — design ready for review. All application phases, real integrations, dataset curation, tests, benchmarks and deployment are pending. Approval authorizes Phase 1 only as the starting point, with verification before each subsequent phase. No paid resource, external repository or provider account has been provisioned.
