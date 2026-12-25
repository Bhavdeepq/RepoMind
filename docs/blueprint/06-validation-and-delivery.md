[RepoMind blueprint](../../BLUEPRINT.md) / 06

# Validation, evaluation and delivery

**No benchmark has run.** All counts below are proposed study sizes, formulas, thresholds or workload targets. The future dashboard should display empty states until measured records exist.

## 1. Build a 120-question evidence set

Use six license-reviewed public repositories at immutable commits, two per primary language family (Python, TypeScript, JavaScript). Include a library and an application in each family where feasible. Record upstream license, provenance, repository ID, exact commit, file hashes, parser coverage and exclusion rules. Review redistribution rights before publishing excerpts. Never include private user material.

Collect 20 questions per repository. Assign one whole repository per language to development and the other to a sealed test set in week 1. Annotate the 60 development items first. Keep the test questions, judgments and runs hidden from tuning. That gives 60 development and 60 held-out questions. Keep related forks, near-duplicates and versions in the same split. This is a pilot study with only three independent held-out repositories. Avoid general claims about all languages or repository sizes.

| Primary task | Per repository | Total | What counts as evidence |
| --- | ---: | ---: | --- |
| Exact definitions and signatures | 3 | 18 | Declaration and relevant contract |
| Behavior and semantic lookup | 3 | 18 | Implementation, branch or returned value |
| Multi-file execution flows | 3 | 18 | Connected sites and intermediate functions |
| Architecture and module boundaries | 2 | 12 | Entry points, imports and registration |
| Debugging | 2 | 12 | Relevant frames, failure conditions and uncertainty |
| Impact and commit review | 2 | 12 | Base and head spans, callers, changed interfaces |
| Documentation | 1 | 6 | Source-backed behavior and usage |
| Test design | 2 | 12 | Signatures, existing conventions and edge cases |
| Insufficient evidence or ambiguity | 2 | 12 | Explicit reason to abstain or clarify |
| **Total** | **20** | **120** | **108 answerable and 12 negative controls** |

For each item, author the question independently of the retriever. Store a reference answer broken into atomic claims, gold spans with relevance grades 0–3, acceptable alternative evidence groups, required multi-hop links, allowed inference, forbidden conclusions, difficulty, task and split. Use a second reviewer for all negatives and multi-hop items and a stratified sample of remaining items. Record agreement and adjudicate disagreements. A solo-reviewed set must be labeled provisional.

Validate that gold OIDs, paths, line ranges and hashes still match the indexed manifest. For comparisons pin both snapshots. After locking the retrieval configurations, pool top candidates from all variants and review unjudged evidence blind to variant before final scoring. Preserve original and adjudicated label versions. Keep a separate small synthetic fixture suite for CI and security regression tests. Never count it as the reported benchmark.

## 2. Controlled five-way experiment

| ID | Retrieval treatment | Question answered |
| --- | --- | --- |
| A | Dense top-k only | How much can the embedding model find by itself? |
| B | Dense and BM25 fused with reciprocal rank fusion | Do exact terms help? |
| C | B plus cross-encoder reranking | Does reranking improve ordering enough to justify latency? |
| D | B plus bounded graph expansion and deterministic path ranking, without the cross-encoder | What does graph traversal add over B? |
| E | B plus intent-specific anchors, query decomposition, graph expansion, reranking, context diversification and a single targeted repair | What does the complete pipeline deliver? |

**Controls.** Fix commits, extraction version, contextual prefixes, chunk boundaries, embedding revision, metadata constraints, total packed tokens, generator revision, output limit and comparable prompts. Use the same mandatory authorization filters everywhere. Disable automatic provider routing and fallback during this comparison. A provider outage produces a recorded failed observation. Run routing experiments separately. E changes multiple variables, so compare B→C and B→D for individual effects and run E-minus-one ablations before attributing a gain.

**Protocol.** Lock the test split before tuning. Record configuration hashes, source revisions, hardware, network region, concurrency, cache condition, seed, temperature, actual resolved provider version and date. Interleave variants in seeded random order. Measure cold and warm retrieval separately, repeat timing trials three times and report independent generation repeats only when authorized. Evaluate retrieval offline first. A single pass over the full set has 600 question-variant pairs, of which 300 are held out. Each held-out variant has 54 answerable questions and six negative controls. Multiple model calls per pair are possible. Estimate the ceiling including judges and retries before running any paid study.

### Metrics and denominators

Define one ranked evaluation unit as a distinct source passage after overlap deduplication. Match a passage to the annotated core lines in the same file and commit. A passage must cover the core fact, not merely touch a line of the same function. Collapse equivalent gold alternatives. For ranking credit, assign each hit to at most one remaining group using a deterministic maximum-grade matching rule. For completeness, separately assess the union of the packed spans. Report answerable and negative subsets separately.

| Metric | Definition |
| --- | --- |
| Recall@5 | Distinct required evidence groups recovered in the first five divided by all required groups. Report questions needing more than five groups separately. |
| Precision@5 | Relevant nonduplicate hits in the first five divided by five. Missing slots count as misses. |
| MRR | Mean reciprocal rank of the first relevant hit in a fixed top-20 list, zero if missing. |
| NDCG@5 | Sum of (2^grade − 1) / log2(rank + 1) through rank five, divided by the ideal ordering for that question. Exclude zero-ideal cases and report count. |
| Context precision and recall | Report labeled packed-passage precision and fraction of required claims covered by packed evidence. Show Ragas context precision and recall separately with the metric implementation and judge revision. |
| Faithfulness and relevance | Judge support of atomic answer claims from supplied context and responsiveness to the question. Record [Ragas metric definitions](https://docs.ragas.io/en/stable/concepts/metrics/available_metrics/), model, prompt revision, failures and human agreement. |
| Citation accuracy and coverage | Report valid commit/path/range rate, semantically supported claim-citation pairs divided by cited pairs, and supported factual claims divided by all factual claims. Zero citations on a factual answer give zero coverage and undefined pair accuracy. |
| Abstention and graph quality | Negative-control abstention rate, false abstention on answerable cases, complete required paths, spurious edges and unresolved references. Do not reward empty answers as faithful. |
| Latency and reliability | p50 and p95 for retrieval, first evidence, first verified section and end-to-end wall time. Include timeout rate, cancellations and error counts. Keep cold starts distinct. |
| Tokens and cost | Sum all online attempts by component, including planning, repair and fallback when enabled. Divide total estimated charges by submitted queries and also show cost per success, unpriced calls, judge spend and indexing cost separately. |

Macro-average per question and show per-repository, task and language breakdowns with sample counts. Report paired differences with stratified bootstrap intervals and disclose that intervals conditional on three held-out repos cannot establish population-wide performance. Record retrieval errors as misses where applicable. Preserve unavailable model judgments as missing with denominators. Report both successful-answer quality and task success over all submissions. Never silently drop a failed case.

**Decision rule.** Security, valid source scope and reproducibility are hard gates. On development data choose the least expensive variant meeting agreed quality and latency goals. Keep graph traversal available for explicit relationship tools even if automatic expansion does not improve aggregate quality. Publish regressions and negative results alongside wins. Do not retune on the sealed split.

**Dashboard.** Show a variant comparison table with confidence intervals, per-task recall bars, paired deltas, latency distributions, a quality-versus-cost scatterplot and a drill-down from each anomaly to ranked passages, graph paths and judgments. Separate development and test, estimated and reported costs, and measured and missing values. Download the manifest, sanitized per-case results and a report that can be regenerated from those records.

## 3. Test strategy and gates

| Layer | Required checks | When |
| --- | --- | --- |
| Domain and property | Unicode and CRLF positions, nested methods, malformed trees, identifier tokenization, scoring formulas, duplicate evidence, routing budgets and citation bounds | Every change |
| Storage and queues | Real PostgreSQL, Redis, Qdrant and Neo4j containers. RLS, scope mismatch, migration rollback strategy, duplicate deliveries, lost leases, cancellation, concurrent builds, partial projections, replay and purge | Relevant pull requests and release |
| Index correctness | Approved fixture Git objects, renamed files, ignored content, large generated assets, symlinks, changed export, alias resolution, circular imports and incremental versus clean manifest equivalence | Parser or pipeline changes |
| GitHub and authentication | State and PKCE binding, replay rejection, access intersection, webhook signature, private-to-public and public-to-private transitions, uninstall and grant revocation mid-stream | Stubbed protocol in CI, controlled GitHub App smoke test before release |
| Retrieval and graph | Known ranking and navigation goldens, ambiguous receivers, exact call sites, cycles and traversal caps. Assert that a missing projection triggers a visible warning. | Every retrieval change |
| Model and workflow | Provider contract fixtures, strict tool schemas, privacy denial, no post-output fallback, cancellation, unavailable prices, atomic reservations, retry bounds, unsupported claims and incomplete evidence | Every change, opt-in live adapter checks |
| Product and accessibility | Component tests, keyboard-only navigation, screen-reader smoke, theme and reduced motion, mobile text fallback, reconnect without a second charge, diff citations and export | Browser CI and manual release review |
| Privacy and abuse | Two users with similar paths, unauthorized file and event IDs, cross-tenant projection hits, untrusted instructions, blocked egress, denied access after revocation, secret canaries in telemetry and generated output | Every release, incidents block rollout |
| Evaluation | Hand-calculated ranking examples, zero denominators, missing judgments, split leakage, version drift, randomized order, report rebuild and safety of exports | Every data or metric change |
| Performance and recovery | Profile 1k and 10k-file fixtures and an over-limit import, concurrent reads during indexing, model memory, queue backpressure, outages, backup restoration and deletion replay | Before raising limits or promoting a build |

**Initial release gates.** Zero unauthorized reads or provider disclosures in isolation tests. All emitted citations must resolve to supplied source on the correct snapshot. All deterministic fixture expectations pass. A failed refresh preserves the active head. Complete restore and purge drills. Record measured p95 and memory on named hardware before setting performance claims. Semantic correctness still needs human audits even when every link resolves.

## 4. Six-week implementation plan

Assume roughly 30 engineering days, with about four days each week for feature work and the remainder for integration, evaluation and review. The estimate applies to an invitation-only pilot. It assumes working credentials, a controlled GitHub repository, sufficient inference hardware, reviewer availability and an agreed API spend cap. Start dataset curation in week 1. If review capacity is limited, preserve validity and extend the study.

| Week | Objective and proposed files | Evidence required before advancement |
| --- | --- | --- |
| 1 · Foundation | Git initialization, decision log, README, Compose, CI, `apps/web/src/app` shell, `apps/backend/src/repomind/{api,security,github,storage}`, migrations and evaluation rubric. Confirm dependency locks, model smoke test, OAuth and least-privilege access. | Clean install, build, login and logout, RLS denial between two users, controlled private-repo permission check. Pin six repositories and the required comparison commits, freeze the repository split and annotate the first 20 development questions. |
| 2 · Source intelligence | `ingest`, `parsing`, `jobs`, `storage/blobs`, repository dashboard, explorer and Monaco. Implement bounded import, exclusions, symbols, exact source links and incremental publication. | Import Python and JS/TS fixtures, map Unicode lines, cancel and retry, preserve old head on failure and demonstrate no code execution. Reach 40 annotated questions. |
| 3 · Grounded retrieval | `services/inference`, `retrieval`, `models`, `workflows`, chat and citation UI. Implement A–C, direct and conversational answers, two provider contracts, usage ledger and live SSE. | Ask a real repository question, reconnect and open exact lines. Verify insufficiency and egress denial. Run development retrieval and cost checks. Reach 60 questions. |
| 4 · Graph and versions | `graph`, Neo4j projection, architecture, dependencies, impact and compare pages. Implement D, inbound traversal and changed-symbol analysis. | Validate supported and unresolved edges, cycles, test candidates, deleted symbols and old/new citations. Reach 80 questions. This is the four-week reduced-scope milestone. |
| 5 · Investigation and generation | `workflows/tasks`, prompts, debugging, docs, test export, settings, E and `evaluation/src`. Add controlled provider fallback and the review loop. | Trace a fixture error, inspect hypotheses, download unexecuted tests and cited docs, verify no writes. Complete 120 questions, adjudicate reference answers and freeze configuration and dataset revisions. |
| 6 · Measurement and release | Evaluation dashboards, `infra`, production Compose, landing page with actual product demo, observability, benchmark report, API reference, setup and recovery docs. | Run all five variants within consented spend, audit judgments, publish real metrics and gaps, rehearse restore and rollback, then decide pilot readiness. If blocked, label the release incomplete. |

**Scope pressure.** First defer extra hosted provider adapters, decorative motion, additional output templates and high-volume optimization. Preserve isolation, truthful measurements, reproducible installation and evidence verification. External security review, high availability, broad language support and demonstrated large-monorepo performance remain post-pilot milestones.

## 5. Delivery ledger

| Deliverable | State |
| --- | --- |
| Architecture, decisions, folder layout, logical schemas, API design, intelligence, security, experiments and roadmap | Draft ready for approval |
| Source code, Git initialization, dependency resolution, environment files, local commands and Docker configuration | Pending approval and implementation |
| Live GitHub integration, provider credentials, index and workflow tests | Pending implementation and controlled fixtures |
| Evaluation dataset, dashboard and benchmark results | Protocol designed. Zero measured runs. |
| Release README, generated API documentation, operating instructions and deployment | Planned. No environment deployed. |

After approval, each phase begins with the objective, exact file list, dependencies and integration risks. Each ends with working files, exact PowerShell and Docker commands, executed checks, observed results, residual risks and a project-state update. Keep the last verified commit, decisions, unfinished work and next validation command in `docs/project-state.md`. A failed phase gate stays open until corrected or explicitly rescoped.
