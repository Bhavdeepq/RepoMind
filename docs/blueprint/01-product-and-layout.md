[RepoMind blueprint](../../BLUEPRINT.md) / 01

# Product and source layout

## Primary journey

A developer signs in, selects an authorized repository and chooses a branch or commit. The dashboard shows the resolved SHA, languages, progress, skipped files and any failed stage. When the first generation becomes readable, opening a search result, graph edge, answer or stack frame always lands on a specific source range. A newer index offers an explicit **Start at latest** action. The current thread keeps its old references.

| Surface | Primary interactions and feedback |
| --- | --- |
| Landing and docs | Lead with a real question and a clickable citation from a licensed, explicitly labeled example. Show file-to-answer flow, graph, architecture, stack, privacy boundaries, GitHub connection CTA and footer links. Until the demo exists, show the design diagram and no simulated product metrics. |
| Dashboard | Import by owner and repository name, browse installations, resume recent work, inspect index coverage, retry or cancel jobs, see budgets and model settings. Empty state explains private access and what is sent to providers. |
| Workspace | Left panel has a lazy directory tree, exact and hybrid search and a symbol outline. Center has pinned tabs, breadcrumbs, read-only Monaco with a line gutter, highlighted ranges, copy link and diff mode. Right has thread history, model picker, context chips, evidence drawer, stop and retry. |
| Architecture and dependencies | Start with directories or modules and their documented entry points. Drill into files and symbols. Filter by edge type, direction and confidence. Select an edge to inspect the call site. Show coverage gaps, omitted nodes and a sortable relationship table. |
| Debug and impact | Review a redacted stack trace before sending. Map frames to snapshot lines. Distinguish observed code from hypotheses. Choose a file or symbol to view direct and transitive dependents, test candidates and unresolved links. |
| Compare and review | Choose two indexed commits, inspect old and new hunks side by side, see changes to symbols, filter impacted modules and request a cited review. Removed symbols link to the base version. |
| Documentation and tests | Choose scope and output type. Preview cited Markdown or a downloadable test file beside existing conventions. Flag generated tests as unexecuted. Export does not grant write access. |
| Evaluation | Compare variants by dataset, split, language and task. Show distributions, uncertainty, failed samples, per-query ranking differences, source judgments and run metadata. Blank measurements say “Not measured”. |
| Settings and usage | Manage GitHub access, local-only mode, allowed providers, per-task preferences, key rotation, retention, appearance and spending caps. Separate estimated, confirmed and unknown charges. |

**Interaction details.** Use a neutral palette with one accent for selection and distinct text labels for evidence, inference and uncertainty. Use monospace for code and identifiers. Support system, light and dark themes. Collapse panes into accessible tabs on narrow screens. Preserve the selected file, line and thread on tab switches. Offer a plain-text source viewer on mobile or editor failure. Avoid animations that move the reading position. Respect reduced motion.

**Keyboard and accessibility.** Ctrl/Cmd+K opens commands, Ctrl/Cmd+P opens files within the focused workspace, Escape cancels transient UI, and F6 cycles panes. Provide visible equivalents, remappable shortcuts, editor escape instructions, focus return, keyboard-resizable separators, non-color status indicators and a polite live region for status or completed sections. Never announce each token. Test contrast, zoom, screen readers and full keyboard journeys.

**State boundaries.** Paths encode repository ID and query parameters encode generation, file ID and line selection. Keep queries and stack traces out of URLs. Query keys include workspace, repository, generation, filters and authorization epoch. TanStack Query holds fetched data in memory. Zustand holds transient layout and selection. Clear both on logout or revocation. Disable shared caching of authenticated responses. Serve Monaco and its workers locally. Never enable extensions or language servers from the repository.

## Planned monorepo

Everything below is proposed. Braces list sibling names. Generated clients and locks appear only after approval. Feature directories contain their own components, hooks and focused tests. Backend module names group files by responsibility, with package markers omitted.

```text
RepoMind/
├── BLUEPRINT.md
├── README.md, CONTRIBUTING.md, SECURITY.md, LICENSE
├── .env.example, .gitignore, .dockerignore, .editorconfig
├── compose.yaml, compose.production.yaml
├── .github/workflows/{web,backend,integration,evaluate,release}.yml
├── apps/
│   ├── web/
│   │   ├── package.json, pnpm-lock.yaml, tsconfig.json, components.json
│   │   ├── next.config.ts, postcss.config.mjs, eslint.config.mjs
│   │   ├── vitest.config.ts, playwright.config.ts, Dockerfile
│   │   ├── public/{icons,fonts,product}
│   │   ├── src/
│   │   │   ├── app/
│   │   │   │   ├── layout.tsx, globals.css, providers.tsx, error.tsx, not-found.tsx
│   │   │   │   ├── (public)/{page.tsx,docs/page.tsx,login/page.tsx,privacy/page.tsx}
│   │   │   │   └── (app)/
│   │   │   │       ├── layout.tsx, loading.tsx, error.tsx
│   │   │   │       ├── dashboard/page.tsx, import/page.tsx, usage/page.tsx
│   │   │   │       ├── settings/{page.tsx,models/page.tsx,security/page.tsx}
│   │   │   │       ├── evaluations/{page.tsx,[runId]/page.tsx}
│   │   │   │       └── repos/[repoId]/
│   │   │   │           ├── layout.tsx, page.tsx, loading.tsx, error.tsx
│   │   │   │           ├── architecture/page.tsx, dependencies/page.tsx
│   │   │   │           ├── debug/page.tsx, impact/page.tsx, compare/page.tsx
│   │   │   │           └── documentation/page.tsx, tests/page.tsx, history/page.tsx
│   │   │   ├── components/{ui,shell,commands,feedback,a11y}
│   │   │   ├── features/
│   │   │   │   ├── landing, auth, repositories, indexing, dashboard
│   │   │   │   ├── explorer, symbols, editor, search, chat, citations
│   │   │   │   ├── architecture, graph, debug, impact, diff, artifacts
│   │   │   │   └── evaluations, usage, models, settings
│   │   │   ├── lib/{api/generated,api/http,api/events,query,validation,theme}
│   │   │   ├── stores/{panels,selection,commands}.ts
│   │   │   └── workers/{monaco,layout}
│   │   └── tests/{unit,components,e2e,accessibility,fixtures}
│   └── backend/
│       ├── pyproject.toml, uv.lock, alembic.ini, Dockerfile
│       ├── migrations/{env.py,versions}
│       ├── src/repomind/
│       │   ├── main.py, settings.py, dependencies.py
│       │   ├── api/
│       │   │   ├── router.py, errors.py, middleware.py, sse.py
│       │   │   ├── routes/{auth,github,repositories,versions,jobs,source,search}.py
│       │   │   ├── routes/{graph,impact,compare,threads,runs,artifacts}.py
│       │   │   ├── routes/{models,credentials,usage,evaluations,health}.py
│       │   │   └── schemas/{identity,index,source,analysis,models,metrics,events}.py
│       │   ├── domain/{identity,scope,snapshots,evidence,usage,policies}.py
│       │   ├── security/{sessions,csrf,authorization,limits,secrets,redaction}.py
│       │   ├── github/{oauth,installations,permissions,client,webhooks}.py
│       │   ├── ingest/{fetch,objects,filters,manifest,incremental,publish}.py
│       │   ├── parsing/{registry,python,javascript,typescript,text,spans,chunking}.py
│       │   ├── parsing/queries/{python,javascript,typescript,tsx}
│       │   ├── graph/{resolve,modules,edges,project,traverse,impact,diff}.py
│       │   ├── retrieval/{tokenize,bm25,dense,fusion,rerank,expand,pack}.py
│       │   ├── workflows/{state,plan,tools,graph,generate,review,stream}.py
│       │   ├── workflows/tasks/{question,architecture,debug,review,docs,tests}.py
│       │   ├── prompts/{planner,answer,debug,docs,review,tests,verifier}
│       │   ├── models/{catalog,router,providers,pricing,budgets,accounting}.py
│       │   ├── storage/{sql,entities,repositories,blobs,vectors,neo4j,redis}.py
│       │   ├── jobs/{celery,dispatch,index,answer,evaluate,reconcile,purge}.py
│       │   └── observability/{logging,metrics,traces,audit}.py
│       └── tests/{unit,property,contracts,integration,security,fixtures,load}
├── services/inference/
│   ├── pyproject.toml, uv.lock, Dockerfile, model-manifest.json
│   ├── src/{server,embeddings,reranker,batching,limits}.py
│   └── tests/{contracts,model_smoke}
├── evaluation/
│   ├── pyproject.toml, uv.lock, Dockerfile, rubric.md
│   ├── datasets/{manifests,questions,qrels,adjudications}
│   ├── src/{variants,runner,ranking,judges,citations,statistics,report}.py
│   └── tests/{metrics,fixtures,reproducibility}
├── contracts/{openapi,events,model-catalog}
├── infra/{gateway,postgres,redis,qdrant,neo4j,otel,backup}
└── docs/{blueprint,decisions,architecture,api,runbooks,benchmarks,project-state.md}
```

HTTP handlers validate and authorize, domain services enforce invariants, storage adapters own queries, and workers invoke the same domain services. A workflow can call typed read tools only. Evaluation uses the production retrieval interface with versioned configuration. A separate runtime can score saved outputs offline. Do not fork retrieval code for the dashboard.
