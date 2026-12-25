[RepoMind blueprint](../../BLUEPRINT.md) / 04

# From Git objects to a defensible answer

## 1. Indexing pipeline

1. **Resolve identity.** Verify login, GitHub repository ID, access and requested ref. Resolve to a full commit OID. Record the extraction policy, grammar builds, resolver revision, chunker, tokenizer, embedding checkpoint, prompt prefix and dimension in a pipeline manifest.
2. **Acquire only source.** Use a restricted, shallow, bare Git fetch for the authorized revision. Verify the fetched commit. Read trees and blobs directly, with no checkout, filters, hooks, submodules, LFS downloads or package execution. If the ref moved, refetch the intended OID or mark it superseded. [Git clone modes](https://git-scm.com/docs/git-clone)
3. **Build a manifest.** Validate relative paths, object modes, sizes and encoding before parsing. Exclude symlinks, gitlinks, binaries, minified bundles, generated assets, dependency trees, caches, build outputs, virtual environments and likely secrets. Interpret ignore rules only as data. User rules may further restrict the baseline. Record counts and reasons. Mark important files such as manifests, entry points, routers, tests, migrations and README sections.
4. **Parse offline.** Tree-sitter produces concrete syntax trees. Language queries lift declarations, decorators, signatures, scopes, imports, exports, references and calls into a common representation. Keep byte offsets and translate to one-based source lines. Parse TSX separately. Process Markdown by headings and selected config by keys. Unsupported text gets explicitly labeled lexical or structural coverage. Parse errors reduce coverage instead of silently dropping a file. [Tree-sitter overview](https://tree-sitter.github.io/tree-sitter/)
5. **Chunk on structure.** Start at functions, methods, class outlines, module-level statements and documentation sections. Include decorators and attached docstrings. Use an initial target of 200–450 embedding tokens. Split large bodies at nested statement blocks, then bounded line windows only for indivisible nodes. Keep the parent signature as metadata. Never concatenate disjoint source ranges into one citation. Use explicit child chunks for long classes. Preserve paths, qualified symbols, imports and heading breadcrumbs in a deterministic retrieval prefix separate from source text.
6. **Represent and rank.** Tokenize qualified names, camelCase, snake_case, paths, error codes and intact identifiers. Produce per-generation BM25 postings. Embed contextual chunks locally in bounded batches. Start with normalized 1,024-dimensional Qwen3-Embedding-0.6B vectors. Use its query instruction format consistently and record model revision. Test BGE reranker base against source queries before making it the default. Its text relevance scores are not evidence of code-specific quality. [Qwen model and runtime requirements](https://huggingface.co/Qwen/Qwen3-Embedding-0.6B) · [BGE cross-encoder](https://huggingface.co/BAAI/bge-reranker-base)
7. **Resolve and project.** Build module and symbol tables, resolve references, materialize directed edge facts and unresolved sites, then upsert Qdrant and Neo4j projections. Verify and publish through the [generation protocol](02-data.md).

### Incremental indexing

Compare verified tree manifests by path, mode and Git object ID. Reuse parse results for identical blobs with matching language and grammar. Cache embeddings within the repository by normalized source, retrieval prefix, model, instruction and tokenizer digest. A move can reuse the parse while invalidating the path-aware vector. Recompute IDF and average lengths for the new corpus. Carry forward unchanged vectors under new scoped point IDs.

Re-resolve changed exports, importers, affected inheritance chains and previously unresolved references. Changes to module resolution, ignore policy or parser rules invalidate affected subtrees or force a full rebuild. Never carry a deleted edge into the new graph. Verify incremental results against a cold rebuild on fixtures, including rename, force push and changed alias cases. This saves parsing and inference, while full projection copies still cost storage and I/O.

## 2. Retrieval and evidence assembly

The settings below are starting hypotheses. Tune on development questions only. Use one frozen configuration for held-out evaluation.

| Stage | Decision |
| --- | --- |
| Scope and intent | Authorize a single generation or explicit diff pair. Identify task, exact symbols, paths, quoted errors and stack locations. Intersect client filters with policy and selected scope. |
| Follow-up handling | Resolve pronouns using the last confirmed selection and a bounded history on the same generation. Retain the original query. Ask for clarification when two definitions remain equally plausible. |
| Planning | Skip model planning for direct lookups. For complex flows allow at most three subqueries total, preserving quoted identifiers. Never allow rewrites to change access, model policy or version. |
| Retrieval | Fetch up to 40 dense and 40 lexical candidates per query in parallel. Exact path, symbol and frame matches are separate deterministic anchors. Use only the channels permitted by the evaluation variant. |
| Lexical score | BM25 with initial k1 = 1.2 and b = 0.75. Use positive IDF log(1 + (N − df + 0.5)/(df + 0.5)) and length-normalized term frequency. Compute statistics over the generation. Treat exact name boosts separately in ablations. |
| Fusion | Deduplicate by chunk ID. Sum 1/(60 + one-based rank) across the active lists, using stable source IDs for ties. This avoids assuming raw cosine and BM25 values share units. [Reciprocal rank fusion](https://qdrant.tech/documentation/search/hybrid-queries/) |
| Graph expansion | For dependency-sensitive requests, expand up to eight high-confidence seeds, usually two hops. Add at most 24 evidence-bearing chunks. Limit fan-out per seed and avoid repeated nodes. Keep seed and edge provenance. |
| Reranking | Score at most 32 shortlisted query and passage pairs, reserving slots for graph candidates when enabled. Clip around the relevant source site within the cross-encoder token limit. Preserve exact stack-frame anchors. Log truncation and timeouts. |
| Packing | Keep diverse evidence by symbol and file, merge overlapping spans, include both ends of important edges and prefer implementation over commentary for behavior. Target 6,000 source tokens or the remaining model budget, whichever is smaller. Reserve room for instructions, conversation and output first. |
| Verification | Allow one bounded retrieval repair for a missing link. Otherwise state which claim cannot be established and show the closest verified references. Do not treat a high retrieval score as proof. |

**Reproducible graph scoring.** For variant D, keep each seed's fused score. A reachable chunk gets the best supporting seed score multiplied by 0.7 per hop and by a relationship weight per edge. Begin with 1.0 for resolved calls, 0.8 for resolved references and 0.5 for import-only edges. Take the maximum over paths and the original score, then sort with stable ID ties. These weights are ranking heuristics, not probabilities. Log the winning path. Variant E uses these scores for shortlisting before reranking.

**Evidence contract.** Each passage has an opaque ID, exact source range, digest, commit, scope, optional graph path and selection reason. The model can refer only to supplied IDs. The server computes all displayed paths and lines. The verifier checks authorization, scope, span containment, current digest, evidence membership and claim coverage. A second semantic review compares high-risk claims with their passages. Structural validity alone cannot establish entailment. Label hypotheses, recommendations and untested generated code distinctly. Omit unsupported factual claims after one repair.

## 3. GraphRAG and impact analysis

| Directed relation | Resolution and evidence |
| --- | --- |
| Module CONTAINS File, File DECLARES Symbol, Class HAS_METHOD Method | Module mapping or declaration and enclosing scope. Attach declaration spans. |
| File IMPORTS Module/File, Module REEXPORTS Symbol | Resolve static import tables, aliases, relative paths, Python packages and supported TS path mappings. Keep package references as external nodes. |
| Function/Method CALLS Function/Method | Record exact call location. Prefer lexical bindings, explicit imports and uniquely known receiver types. |
| Class EXTENDS Class, Symbol REFERENCES Symbol | Record definition or use site, original identifier and resolution method. |
| Test EXERCISES Symbol | Direct static call from a test or an explicit test binding. Name similarity alone yields a suggested test, never a coverage claim. |
| Module DEPENDS_ON Module | Derived aggregate of import or call facts. Preserve counts and backing edge IDs for drill-down. |

Resolve in language scope order. Shadowed names, monkey patching, dynamic imports, reflection, dependency injection and ambiguous receivers can remain unresolved. Label facts **declared**, **statically resolved**, **inferred** or **unresolved** with a reason. Inferences are opt-in in the graph and excluded from definite caller counts. Show unresolved site counts and parse coverage alongside results.

Use parameterized Cypher templates with scoped seeds, constrained intermediate nodes and edges, allowlisted relation types, direction and hard hop, node and time limits. Reject cross-generation paths. Prioritize explicit call sites over import-only paths, penalize additional hops and stop at vendor boundaries, cycles and traversal caps. Rehydrate the relevant spans for each path before generation. Never accept model-authored Cypher. [Neo4j query tuning](https://neo4j.com/docs/cypher-manual/5/planning-and-tuning/query-tuning/)

**Worked design example, fictional.** A checkout handler calls a pricing function that invokes a tax calculator. An impact request on the tax calculator follows incoming calls to pricing and then checkout. Show each call site, then separately list tests referencing pricing. A file that merely imports the tax module belongs in a lower-confidence group. A runtime plugin with no statically known binding remains an open question. The example is illustrative and carries no benchmark score.

**Commit comparison.** Compute file hunks from stored source. Match symbols by qualified name, signature and content with ambiguity labels for moves. Traverse incoming edges in the base for deleted or changed symbols and in the head for introduced or changed symbols. Compare caller sets, show test candidates and identify stale references. Cite both generations separately. Missing or excluded files cannot establish deletion.

## 4. LangGraph workflow

```mermaid
flowchart TD
  Start["Authorize, pin versions and reserve budget"] --> Plan["Classify intent and select tools"]
  Plan -->|exact lookup| Lookup["Deterministic source or graph lookup"]
  Plan -->|question| Retrieve["Hybrid retrieval"]
  Plan -->|debug| Frames["Parse and map stack frames"]
  Plan -->|review| Diff["Compare base and head"]
  Frames --> Retrieve
  Diff --> Retrieve
  Retrieve --> Route{"Needs relationships?"}
  Route -->|yes| Graph["Architecture, dependency or impact traversal"]
  Route -->|no| Pack["Rerank and pack evidence"]
  Graph --> Pack
  Lookup --> Check["Validate evidence"]
  Pack --> Check
  Check -->|one missing link| Repair["Bounded targeted search"]
  Repair --> Pack
  Check -->|insufficient| Abstain["Report limits and confirmed evidence"]
  Check -->|direct result| Direct["Render deterministic result"]
  Check -->|supported| Compose["Answer, debug, review, docs or test writer"]
  Compose --> Verify["Review claims and source links"]
  Verify -->|one correction| Compose
  Verify -->|unsupported after retry| Abstain
  Verify -->|approved sections| Finish["Persist, stream and settle usage"]
  Direct --> Finish
  Abstain --> Finish
```

**State.** Typed state stores principal and policy references, generation IDs, thread and run IDs, task, normalized request, selection, subqueries, hit IDs, evidence paths, remaining budgets, retry counts, validation outcome, artifact references and usage. Keep secrets outside graph state. Persist only the minimum resumable stage metadata. Recheck authorization on resumption. LangGraph coordinates conditional edges and bounded retries. Simple read endpoints bypass generation. [LangGraph workflows](https://docs.langchain.com/oss/python/langgraph/workflows-agents)

**Tools.** Search, read span, resolve symbol, list callers, list callees, trace path, compare commits and find test references use strict Pydantic contracts. Server code injects immutable scope, validates every ID and caps result sizes. No URL, shell, arbitrary SQL or repository write tool exists. A model can propose a permitted tool call. The server decides if it runs.

| Specialist | Specific behavior and output |
| --- | --- |
| Planner and retrieval | Preserve exact tokens, choose deterministic or decomposed search and return ranked evidence plus missing links. |
| Architecture and dependency | Identify entry points from manifests and declarations. Summarize module boundaries and distinguish inferred execution order from observed call sites. |
| Debugging | Parse Python and JS/TS frames locally, normalize paths, map only unique suffix matches, identify version mismatch and isolate third-party frames. Return observed facts, ranked hypotheses, relevant fixes and a regression-test plan. |
| Documentation | Select README, API, module, function, architecture or dependency outline. Generate section by section and attach source links. Flag unknown installation or runtime behavior. |
| Review and tests | Compare changed behavior and inbound paths. Inspect existing frameworks, fixtures, mocks, signatures and error branches. Draft cases with expected behavior, syntax-check as data only, and export with a separate evidence manifest. |
| Reviewer | Validate provenance, semantic support and answer completeness. Refrain from unsupported conclusions. No autonomous repair commits or execution. |

## 5. Model routing

One server-side catalog describes provider, deployment ID, supported tasks, input and output limits, structured response and tool capabilities, region, retention policy, price revision and health. Start with two independently tested adapters. Introduce OpenAI, Anthropic, Gemini, DeepSeek and Qwen deployments as their contract and privacy tests pass. A model family and its hosting provider are separate catalog fields. [LiteLLM routing mechanics](https://docs.litellm.ai/docs/routing)

| Task | Complexity signal | Route requirement |
| --- | --- | --- |
| Simple code question | Exact symbol, one local definition | Deterministic result or economical low-latency model |
| Complex reasoning | Cross-file behavior, multiple constraints | Evidence synthesis, structured claims and adequate context |
| Architecture | Several modules, broad coverage | Hierarchical summaries with traceable section sources |
| Debugging | Multiple stack frames or contradictory evidence | Structured hypotheses, fixes and test proposals |
| Documentation | Long formatted output | Stable Markdown and bounded section generation |
| Code review | Two versions and changed contracts | Paired evidence, severity and uncertainty |
| Test generation | Existing fixtures and edge cases | Code output, framework fidelity and adequate output limit |

1. Apply workspace policy, user consent, credential ownership, approved endpoint, revision, context size, health and budget filters **before** ranking. No eligible model returns evidence-only mode. A pinned model is binding unless the user has explicitly authorized fallback.
2. In automatic mode choose the eligible model with the best measured task quality that meets latency and cost constraints. Until sufficient measurements exist, use an administrator-configured priority per task and label it unbenchmarked. No provider gets a universal preference.
3. Bound one run to three planned searches, eight tool calls, one retrieval repair, one answer correction and an overall deadline. Apply a separate limit of four generation requests across planning, writing, semantic review and correction, plus one shared transport retry or fallback. If the remaining allowance cannot support a verified answer, return the confirmed evidence. Enforce limits in the supervisor. Retry transient transport errors with jitter and honor Retry-After. Allow at most one alternative deployment within the same remaining budget and privacy boundary. Disable duplicate library retries. Never retry a policy denial, bad credentials or ambiguous billable completion blindly.
4. Reserve the maximum priced request and permitted retry exposure atomically. Reconcile per attempt using provider usage. Charge uncached input, cached input and output at their applicable rates, plus any separately billed tools. Divide by the price unit, usually one million tokens. Never double-count cached tokens. Keep provider-reported charges separate from estimates. Missing prices are unknown and disqualify a route under a strict cap.
5. Record model revision, decision reason, token categories, latency, cost basis, cancellation and fallback. Keep inference infrastructure costs and offline judge costs separate from online API charges. Present totals with unknown-call counts.
