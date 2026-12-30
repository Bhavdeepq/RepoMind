"use client";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { motion } from "motion/react";
import { useEffect, useRef, useState } from "react";
import {
  ArrowUpRight,
  BookOpen,
  Braces,
  ChevronRight,
  Code2,
  FileCode2,
  GitCommitHorizontal,
  Layers,
  LoaderCircle,
  Moon,
  Plus,
  RefreshCw,
  Sun,
  Trash2,
  Search,
  X,
} from "lucide-react";
import { read, type Health } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { CopyButton, ThemeIconSwap } from "@/components/ui/swiss-controls";
import { Viewer } from "./viewer";
import { RepositoryGraph, type GraphData } from "./repository-graph";

type Job = {
  id: string;
  repository: string;
  sha: string | null;
  requested_sha: string | null;
  state: string;
  processed: number;
  total: number;
  reused: number;
  error: string | null;
  summary: {
    files: number;
    symbols: number;
    partial: number;
    chunks: number;
    skipped: Record<string, number>;
  };
};
type FileRow = {
  id: string;
  path: string;
  language: string;
  status: string;
  symbols: number;
};
type Item = { name: string; kind: string; start: number; end: number };
type Source = {
  path: string;
  sha: string;
  source: string;
  language: string;
  analysis: {
    symbols: Item[];
    imports: { line: number; text: string }[];
    status: string;
  };
};
import { busy, change, type Action } from "@/lib/imports";
export function Explorer({
  personal,
}: { personal?: { login: string; csrfToken: string } } = {}) {
  const { dark, toggle } = useTheme();
  const root = personal ? "/workspace/indexes" : "/public/indexes";
  const scope = personal?.login ?? null;
  const [chosen, choose] = useState("");
  const [pending, track] = useState("");
  const [mapId, setMapId] = useState("");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const id = params.get("map");
    if (params.has("project")) choose(params.get("project")!);
    if (id) {
      choose(id);
      setMapId(id);
    }
  }, []);
  const [dismissed, dismiss] = useState("");
  const [repo, edit] = useState("");
  const [sha, pin] = useState("");
  const modal = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => read<Health>("/health/live"),
  });
  const jobs = useQuery({
    queryKey: ["indexes", scope],
    queryFn: () => read<Job[]>(root),
    refetchInterval: (query) => (query.state.data?.some(busy) ? 1000 : 10000),
  });
  const action = useMutation({
    mutationFn: (input: Action) => change(input, root, personal?.csrfToken),
    onSuccess: (id, input) => {
      if ("remove" in input) {
        choose("");
        track("");
      } else if (!("cancel" in input)) {
        track(id);
        setMapId(id);
        modal.current?.close();
        edit("");
        pin("");
      }
      client.invalidateQueries({ queryKey: ["indexes", scope] });
    },
  });
  const all = jobs.data ?? [];
  const recent = all.find((j) => j.id === pending);
  useEffect(() => {
    if (!personal && recent?.state === "ready")
      window.location.assign("/?project=" + encodeURIComponent(recent.id));
  }, [personal, recent?.state, recent?.id]);
  const shown =
    recent?.state === "ready"
      ? recent
      : (all.find((j) => j.id === chosen && j.state === "ready") ??
        all.find((j) => j.state === "ready"));
  const latest = all[0];
  const operation =
    recent && recent.state !== "ready"
      ? recent
      : (all.find(busy) ??
        (latest && latest.id !== dismissed && latest.state !== "ready"
          ? latest
          : undefined));
  const versions = all.filter(
    (j, index) =>
      j.state === "ready" &&
      all.findIndex(
        (v) =>
          v.state === "ready" &&
          v.repository === j.repository &&
          v.sha === j.sha,
      ) === index,
  );
  const open = () => {
    action.reset();
    modal.current?.showModal();
  };
  return (
    <div className={dark ? "surface dark explorer" : "surface explorer"}>
      <header>
        <Link className="logo" href="/">
          <Layers size={25} /> RepoMind
        </Link>
        <ChevronRight className="crumb" size={15} />
        <span className="desk">
          {personal ? personal.login + " · Workspace" : "Public explorer"}
        </span>
        <div className="tools">
          <button
            className="theme"
            aria-label={dark ? "Use light theme" : "Use dark theme"}
            onClick={toggle}
          >
            <ThemeIconSwap
              dark={dark}
              sun={<Sun size={16} />}
              moon={<Moon size={16} />}
            />
          </button>
          {shown && (
            <select
              aria-label="Repository and commit"
              value={shown.id}
              onChange={(e) => {
                choose(e.target.value);
                track("");
              }}
            >
              {versions.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.repository} · {j.sha?.slice(0, 8)}
                </option>
              ))}
            </select>
          )}
          {shown && (
            <button
              title="Index the latest default branch"
              aria-label="Refresh repository"
              className="outline"
              disabled={
                action.isPending ||
                all.some((j) => busy(j) && j.repository === shown.repository)
              }
              onClick={() => action.mutate({ repository: shown.repository })}
            >
              <RefreshCw size={16} />
            </button>
          )}
          {shown && (
            <button
              className="outline"
              title="Delete local revision"
              aria-label="Delete local revision"
              disabled={
                action.isPending ||
                all.some((j) => busy(j) && j.repository === shown.repository)
              }
              onClick={() => {
                if (
                  window.confirm(
                    "Delete all local copies of " +
                      shown.repository +
                      " at " +
                      shown.sha?.slice(0, 8) +
                      " from this index? This cannot be undone.",
                  )
                )
                  action.mutate({ remove: shown.id });
              }}
            >
              <Trash2 size={16} />
            </button>
          )}
          <button className="primary" onClick={open}>
            <Plus size={17} />
            Import
          </button>
          {!personal && health.data?.googleConfigured && (
            <a
              className="outline"
              href="/api/v1/auth/google/start?destination=/workspace"
            >
              Sign in with Google
            </a>
          )}
        </div>
      </header>
      {jobs.isError && (
        <p role="alert">
          Cannot reach the local index. Start the API with Local.ps1 Api.
        </p>
      )}
      {action.isError && !modal.current?.open && (
        <p role="alert">{action.error.message}</p>
      )}
      {operation && (
        <div className="job" role="status">
          {busy(operation) && (
            <LoaderCircle className="animate-spin" size={16} />
          )}
          {operation.repository} · {operation.error ?? operation.state}{" "}
          {operation.state === "parsing" &&
            `${operation.processed} / ${operation.total} files`}
          {busy(operation) ? (
            <button onClick={() => action.mutate({ cancel: operation.id })}>
              Cancel
            </button>
          ) : (
            <>
              <button
                onClick={() =>
                  action.mutate({
                    repository: operation.repository,
                    commit: operation.requested_sha,
                  })
                }
              >
                Retry
              </button>
              <button
                onClick={() => {
                  dismiss(operation.id);
                  track("");
                }}
              >
                Dismiss
              </button>
            </>
          )}
        </div>
      )}
      {shown && !jobs.isError ? (
        <Workspace
          preview={mapId === shown.id}
          closePreview={() => setMapId("")}
          key={shown.id}
          run={shown}
          versions={versions.filter(
            (v) => v.repository === shown.repository && v.sha !== shown.sha,
          )}
          root={root}
          csrf={personal?.csrfToken}
          dark={dark}
        />
      ) : (
        <section className="empty">
          <BookOpen size={36} />
          <h1>
            {jobs.isPending
              ? "Reading indexes…"
              : operation && busy(operation)
                ? "Indexing source…"
                : "Explore a public repository"}
          </h1>
          <p>
            Choose a public GitHub project to explore its files and ask
            questions.
          </p>
          <button className="primary" onClick={open}>
            Import repository
          </button>
        </section>
      )}
      <dialog ref={modal} aria-labelledby="import-title">
        <button
          className="close"
          aria-label="Close"
          onClick={() => modal.current?.close()}
        >
          <X size={20} />
        </button>
        <span className="eyebrow">Local index</span>
        <h2 id="import-title">Import from GitHub</h2>
        <p>
          Public repositories only.{" "}
          {personal
            ? "This index belongs to your workspace."
            : "This index is shared on this device."}{" "}
          Each repository keeps its three most recently indexed commits.
        </p>
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate({
              repository: repo
                .trim()
                .replace(/^https?:\/\/github\.com\//i, "")
                .replace(/\/$/, "")
                .replace(/\.git$/i, ""),
              commit: sha.trim() || null,
            });
          }}
        >
          <label>
            GitHub link or project name
            <input
              value={repo}
              onChange={(e) => edit(e.target.value)}
              required
              maxLength={170}
              placeholder="https://github.com/pallets/click"
            />
          </label>
          <details open={!!sha}>
            <summary>Choose a specific version (optional)</summary>
            <label>
              Commit ID
              <input
                value={sha}
                onChange={(e) => pin(e.target.value)}
                placeholder="Leave blank for the latest version"
                pattern="[0-9a-f]{40}"
              />
            </label>
          </details>
          {action.isError && <p role="alert">{action.error.message}</p>}
          <button type="submit" className="primary" disabled={action.isPending}>
            Start indexing <ChevronRight size={16} />
          </button>
        </form>
      </dialog>
    </div>
  );
}

type Hit = {
  file: string;
  path: string;
  start: number;
  end: number;
  snippet: string;
  evidenceId: string;
  url: string;
};
type Reply = {
  results: Hit[];
  edges?: (Hit & { target: string; hops: number })[];
  method?: string;
  steps?: string[];
  assessment?: string;
  verifiedRefs?: number;
  task?: string;
  draft?: string;
  route?: string;
  inferenceMs?: number;
  outputTokens?: number;
};
function Workspace({
  preview,
  closePreview,
  versions,
  run,
  root,
  csrf,
  dark = false,
}: {
  preview: boolean;
  closePreview: () => void;
  versions: Job[];
  run: Job;
  root: string;
  csrf?: string;
  dark?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const graphDialog = useRef<HTMLDialogElement>(null);
  const [graphOpen, setGraphOpen] = useState(false);
  const [citation, select] = useState({ line: 1, n: 0 });
  const [mode, chooseMode] = useState("lexical");
  const stats = useQuery({
    queryKey: ["usage", root, run.id],
    queryFn: () =>
      read<{
        requests: number;
        p95: number;
        generated: number;
        vectors: number;
        fallbacks: number;
        backups: number;
      }>(root + "/" + run.id + "/metrics"),
    refetchInterval: 30000,
  });
  const searching = ["search", "dense", "lexical"].includes(mode);
  const historyKey = "repomind:" + root + ":" + run.id;
  type Turn = { question: string; mode: string; answer: Reply };
  const [history, save] = useState<Turn[]>(() => {
    try {
      return JSON.parse(sessionStorage.getItem(historyKey) ?? "[]") as Turn[];
    } catch {
      return [];
    }
  });
  const [retain, keep] = useState(history.length > 0);
  const [replay, restore] = useState<Reply | null>(null);
  const [previous, remember] = useState(
    history.at(-1)?.question.slice(0, 120) ?? "",
  );
  const [phase, stage] = useState("");
  const durable = useQuery({
    queryKey: ["history", root, run.id],
    queryFn: () =>
      read<{ question: string; task: string; response: Reply }[]>(
        root + "/" + run.id + "/history",
      ),
    enabled: retain,
    staleTime: 0,
  });
  const clearHistory = useMutation({
    mutationFn: async () => {
      const r = await fetch("/api/v1" + root + "/" + run.id + "/history", {
        method: "DELETE",
        headers: {
          "X-RepoMind-Local": "1",
          ...(csrf ? { "X-CSRF-Token": csrf } : {}),
        },
      });
      if (!r.ok) throw new Error("Unable to clear history");
    },
    onSuccess: () => {
      durable.refetch();
      save([]);
      restore(null);
      sessionStorage.removeItem(historyKey);
    },
  });

  const [follow, continueThread] = useState(false);
  const lookup = useMutation({
    mutationFn: async (query: string) => {
      restore(null);
      stage("Retrieving…");
      const response = await fetch(
        "/api/v1" + root + "/" + run.id + (searching ? "/search" : "/ask"),
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-RepoMind-Local": "1",
            ...(csrf ? { "X-CSRF-Token": csrf } : {}),
          },
          body: JSON.stringify(
            searching
              ? { query, mode: mode === "search" ? "hybrid" : mode }
              : {
                  query,
                  mode,
                  previous: follow ? previous : "",
                  save: retain,
                  base: mode === "compare" ? versions[0]?.id : undefined,
                },
          ),
        },
      );
      if (!response.ok) throw new Error("Search unavailable");
      if (searching) return (await response.json()) as Reply;
      stage("Checking evidence…");
      const packet = (await response.text()).split("event: answer\ndata: ")[1];
      if (!packet) throw new Error("Missing answer");
      const answer = JSON.parse(packet) as Reply;
      if (retain) {
        const next = [...history, { question: query, mode, answer }].slice(-6);
        save(next);
        try {
          sessionStorage.setItem(historyKey, JSON.stringify(next));
        } catch {
          keep(false);
        }
      }
      if (retain) durable.refetch();
      remember(query.slice(0, 120));
      return answer;
    },
  });
  const reply = replay ?? lookup.data;
  const [path, setPath] = useState("");
  const [query, search] = useState("");
  const [tab, show] = useState("Files");
  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const file = params.get("file");
    const targetLine = Number(params.get("line"));
    if (params.get("project") === run.id && file) {
      setPath(file);
      if (Number.isFinite(targetLine) && targetLine > 0) {
        select({ line: targetLine, n: 1 });
      }
      show("Source");
    }
  }, [run.id]);
  const base = root + "/" + run.id + "/files";
  const files = useQuery({
    queryKey: ["files", run.id],
    queryFn: () => read<FileRow[]>(base),
  });
  const graph = useQuery({
    queryKey: ["graph", root, run.id],
    queryFn: () => read<GraphData>(root + "/" + run.id + "/graph"),
    enabled: graphOpen || preview,
  });
  const list = files.data ?? [];
  useEffect(() => {
    if (graphOpen && !path && graph.data?.edges.length) {
      const first = graph.data.nodes.find(
        (node) => node.path === graph.data?.edges[0].source,
      );
      if (first) setPath(first.id);
    }
  }, [graphOpen, graph.data, path]);
  const file =
    list.find((f) => f.id === path) ??
    list.find((f) => /^readme\.md$/i.test(f.path)) ??
    list.find((f) => f.symbols > 0) ??
    list[0];
  const matches = list.filter((f) =>
    f.path.toLowerCase().includes(query.toLowerCase()),
  );
  const content = useQuery({
    queryKey: ["file", run.id, file?.id],
    queryFn: () => read<Source>(base + "/" + file.id),
    enabled: !!file,
  });
  const s = run.summary;
  const skipped = Object.values(s.skipped).reduce((a, b) => a + b, 0);
  if (preview)
    return (
      <section className="project-stage">
        <div className="stage-heading">
          <h2>{run.repository}</h2>
          <button onClick={closePreview}>
            Browse files & ask questions <ChevronRight size={16} />
          </button>
        </div>
        {graph.isError || files.isError ? (
          <p>Could not load the map. You can still browse files.</p>
        ) : graph.data && file ? (
          <RepositoryGraph
            start3D
            data={graph.data}
            current={file.path}
            onSelect={(id, line = 1) => {
              setPath(id);
              select({ line, n: citation.n + 1 });
            }}
            onOpen={() => {
              closePreview();
              show("Source");
            }}
          />
        ) : (
          <p>Building your project map…</p>
        )}
      </section>
    );
  return (
    <>
      <div className="facts">
        <button
          className="search-trigger"
          onClick={() => {
            setGraphOpen(true);
            graphDialog.current?.showModal();
          }}
        >
          <Layers size={15} /> Repository graph
        </button>
        <dialog
          ref={graphDialog}
          className="code-search graph-dialog"
          aria-labelledby="graph-title"
          onClose={() => setGraphOpen(false)}
        >
          <button
            className="close"
            aria-label="Close graph"
            onClick={() => graphDialog.current?.close()}
          >
            <X size={18} />
          </button>
          <h2 id="graph-title">Repository graph</h2>
          <p>
            Each dot is a file. Arrows on the 2D map point to files it uses.
          </p>
          {graph.isError ? (
            <p>Could not load the graph.</p>
          ) : graphOpen && graph.data && file ? (
            <RepositoryGraph
              data={graph.data}
              current={file.path}
              onSelect={(id, line = 1) => {
                setPath(id);
                select({ line, n: citation.n + 1 });
              }}
              onOpen={() => {
                graphDialog.current?.close();
                show("Source");
              }}
            />
          ) : (
            <p>Loading graph…</p>
          )}
        </dialog>
        <button
          className="search-trigger"
          onClick={() => dialog.current?.showModal()}
        >
          <Search size={15} /> Search or ask
        </button>
        <dialog
          ref={dialog}
          aria-labelledby="search-title"
          className="code-search"
        >
          <button
            className="close"
            aria-label="Close search"
            onClick={() => dialog.current?.close()}
          >
            <X size={18} />
          </button>
          <h2 id="search-title">Search {run.repository}</h2>
          <p>Local only · {run.sha?.slice(0, 8)}</p>
          {typeof stats.data?.requests === "number" && (
            <section className="run-metrics" aria-label="Local usage">
              <span>{stats.data.vectors.toLocaleString("en-US")} vectors</span>
              <span>{stats.data.requests} requests</span>
              <span>p95 {stats.data.p95} ms</span>
              <span>{stats.data.generated} output tokens</span>
              <span>{stats.data.fallbacks} fallbacks</span>
              <span>
                {stats.data.backups ? "Backup costs unpriced" : "$0 API spend"}
              </span>
            </section>
          )}
          <select
            aria-label="Task"
            disabled={lookup.isPending}
            value={mode}
            onChange={(e) => {
              restore(null);
              chooseMode(e.target.value);
              lookup.reset();
            }}
          >
            <option value="search">Hybrid search</option>
            <option value="lexical">Keyword search</option>
            {!!stats.data?.vectors && (
              <option value="dense">Vector search</option>
            )}
            <option value="auto">Auto · choose task</option>
            <option value="explain">Ask about code</option>
            <option value="calls">Trace symbol calls</option>
            <option value="impact">Trace impact</option>
            <option value="debug">Debug</option>
            <option value="tests">Draft tests</option>
            <option value="docs">Draft documentation</option>
            {versions.length > 0 && (
              <option value="compare">
                Compare with {versions[0].sha?.slice(0, 8)}
              </option>
            )}
          </select>
          <div className="thread-tools">
            <label>
              <input
                type="checkbox"
                checked={retain}
                disabled={lookup.isPending}
                onChange={(e) => {
                  keep(e.target.checked);
                  if (!e.target.checked) {
                    save([]);
                    restore(null);
                    remember("");
                    continueThread(false);
                    lookup.reset();
                    try {
                      sessionStorage.removeItem(historyKey);
                    } catch {}
                  }
                }}
              />{" "}
              Save answers in local database
              {root.startsWith("/public") ? " (shared on this device)" : ""}
            </label>
            {retain && (
              <button type="button" onClick={() => clearHistory.mutate()}>
                Clear saved history
              </button>
            )}
            {retain && !!durable.data?.length && (
              <select
                aria-label="Resume saved answer"
                value=""
                onChange={(e) => {
                  const t = durable.data?.[Number(e.target.value)];
                  if (t) {
                    restore(t.response);
                    chooseMode(t.task);
                    remember(t.question.slice(0, 120));
                    continueThread(true);
                  }
                }}
              >
                <option value="" disabled>
                  Resume saved answer
                </option>
                {durable.data.map((t, i) => (
                  <option key={i} value={i}>
                    {t.question.slice(0, 64)}
                  </option>
                ))}
              </select>
            )}
            {!!history.length && (
              <select
                aria-label="Resume question"
                disabled={lookup.isPending}
                value=""
                onChange={(e) => {
                  const turn = history[Number(e.target.value)];
                  if (turn) {
                    restore(turn.answer);
                    chooseMode(turn.mode);
                    remember(turn.question.slice(0, 120));
                    continueThread(true);
                  }
                }}
              >
                <option value="" disabled>
                  Resume question
                </option>
                {history.map((t, i) => (
                  <option key={i} value={i}>
                    {t.question.slice(0, 64)}
                  </option>
                ))}
              </select>
            )}
          </div>
          {previous && !searching && mode !== "compare" && (
            <label style={{ display: "block" }}>
              <input
                type="checkbox"
                checked={follow}
                onChange={(e) => continueThread(e.target.checked)}
              />{" "}
              Follow up on {previous}
            </label>
          )}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const q = String(new FormData(e.currentTarget).get("q")).trim();
              if (mode === "compare") lookup.mutate("Compare");
              else if (q) lookup.mutate(q);
            }}
          >
            <input
              name="q"
              aria-label="Search code"
              placeholder={
                searching
                  ? "Enter a symbol or keywords"
                  : "Ask about a symbol, file or error"
              }
              maxLength={384}
              hidden={mode === "compare"}
              required={mode !== "compare"}
            />
            <button className="primary" disabled={lookup.isPending}>
              {lookup.isPending
                ? phase
                : searching
                  ? "Search"
                  : mode === "compare"
                    ? "Compare"
                    : "Ask"}
            </button>
          </form>
          {lookup.isError && (
            <p role="alert">Could not search this revision.</p>
          )}
          {reply?.method && <p>Search method · {reply.method}</p>}
          {reply?.draft && (
            <section>
              <small>
                {reply.task} · {reply.route} · {reply.inferenceMs} ms ·{" "}
                {reply.verifiedRefs ?? 0} source ranges checked
              </small>
              {(!!reply.outputTokens ||
                reply.route === "backup completion") && (
                <p>
                  AI draft · Verify against the source. Generated code is
                  untested.
                </p>
              )}
              {reply.steps && <p>{reply.steps.join(" → ")}</p>}
              {reply.assessment && <p>{reply.assessment}</p>}
              <pre>{reply.draft}</pre>
              {(!!reply.outputTokens ||
                reply.route === "backup completion") && (
                <button
                  type="button"
                  onClick={() => {
                    const href = URL.createObjectURL(
                      new Blob(
                        [
                          reply.draft ?? "",
                          "\n\nUnverified draft · " +
                            run.repository +
                            " @ " +
                            run.sha +
                            "\n",
                          ...reply.results.map((h) => h.url + "\n"),
                        ],
                        { type: "text/plain" },
                      ),
                    );
                    const link = document.createElement("a");
                    link.href = href;
                    link.download = "repomind-draft.txt";
                    link.click();
                    setTimeout(() => URL.revokeObjectURL(href), 1000);
                  }}
                >
                  Save draft and sources
                </button>
              )}
              {!!reply.edges?.length && (
                <details>
                  <summary>Dependency paths ({reply.edges.length})</summary>
                  {reply.edges.map((edge) => (
                    <a
                      key={edge.evidenceId}
                      href={edge.url}
                      rel="noreferrer"
                      target="_blank"
                    >
                      Hop {edge.hops} · {edge.path}:{edge.start} → {edge.target}
                    </a>
                  ))}
                </details>
              )}
              {!!reply.results.length && <h3>Source evidence</h3>}
            </section>
          )}
          {reply?.results.length === 0 && !reply.draft && (
            <p>No matching source found in this revision.</p>
          )}
          {reply?.results.map((hit, index) => (
            <article key={hit.evidenceId}>
              <button
                onClick={() => {
                  select({ line: hit.start, n: citation.n + 1 });
                  setPath(hit.file);
                  show("Source");
                  dialog.current?.close();
                }}
              >
                [{index + 1}] {hit.path} · L{hit.start}–{hit.end}
                <pre>{hit.snippet}</pre>
              </button>
              <a href={hit.url} target="_blank" rel="noreferrer">
                View on GitHub ↗
              </a>
            </article>
          ))}
        </dialog>
        <span className="success">● Indexed</span>
        <span>{s.files} files</span>
        <span>{s.symbols.toLocaleString("en-US")} symbols</span>
        <span>{s.chunks.toLocaleString("en-US")} chunks</span>
        <span>{run.reused} reused</span>
        <details>
          <summary>
            {skipped} skipped · {s.partial} partial
          </summary>
          <div>
            {Object.entries(s.skipped).map(([key, count]) => (
              <div key={key}>
                {key} · {count}
              </div>
            ))}
            Partial files contain syntax errors.
          </div>
        </details>
        <a
          href={`https://github.com/${run.repository}/commit/${run.sha}`}
          target="_blank"
          rel="noreferrer"
        >
          <GitCommitHorizontal size={17} />
          {run.sha?.slice(0, 10)}
          <ArrowUpRight size={14} />
        </a>
      </div>
      <div className="mobile-tabs">
        {["Files", "Source", "Outline"].map((t) => (
          <button key={t} aria-pressed={t === tab} onClick={() => show(t)}>
            {t === tab && (
              <motion.span
                layoutId="explorer-mobile-tab"
                className="mobile-tab-bar"
                transition={{ type: "spring", stiffness: 520, damping: 34 }}
              />
            )}
            <span>{t}</span>
          </button>
        ))}
      </div>
      <div className="workbench" data-panel={tab}>
        <aside className="browser-pane">
          <h2>
            Files <small>{matches.length}</small>
          </h2>
          <label className="filter">
            <Search size={15} />
            <input
              type="search"
              aria-label="Search files"
              placeholder="Filter by path"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
          </label>
          <div className="rows">
            {files.isError
              ? "Could not load files"
              : !matches.length
                ? "No matching files"
                : matches.map((f) => (
                    <button
                      key={f.id}
                      className="file-row"
                      aria-pressed={f === file}
                      title={f.path}
                      onClick={() => {
                        select({ line: 1, n: citation.n + 1 });
                        setPath(f.id);
                        show("Source");
                      }}
                    >
                      {f === file && (
                        <motion.span
                          layoutId="explorer-file-bar"
                          className="row-active-bar"
                          transition={{
                            type: "spring",
                            stiffness: 520,
                            damping: 34,
                          }}
                        />
                      )}
                      <FileCode2 size={15} />
                      <span dir="rtl">
                        <bdi>{f.path}</bdi>
                      </span>
                    </button>
                  ))}
          </div>
        </aside>
        {content.data ? (
          <DocumentPane
            key={file.id + ":" + citation.n}
            initial={citation.line}
            doc={content.data}
            repo={run.repository}
            runId={run.id}
            fileId={file.id}
            jump={() => show("Source")}
            dark={dark}
          />
        ) : (
          <section className="source-pane">
            {content.isError ? "Source unavailable" : "Loading source…"}
          </section>
        )}
      </div>
    </>
  );
}

function DocumentPane({
  initial,
  doc,
  repo,
  runId,
  fileId,
  jump,
  dark = false,
}: {
  initial: number;
  doc: Source;
  repo: string;
  runId: string;
  fileId: string;
  jump: () => void;
  dark?: boolean;
}) {
  const [line, go] = useState(initial);
  const [filter, find] = useState("");
  const items = doc.analysis.symbols.filter((s) =>
    s.name.toLowerCase().includes(filter.toLowerCase()),
  );
  const href = `https://github.com/${repo}/blob/${doc.sha}/${doc.path.split("/").map(encodeURIComponent).join("/")}#L${line}`;
  return (
    <>
      <section className="source-pane">
        <h2>
          <Code2 size={16} />
          <span title={doc.path}>{doc.path}</span>
          <CopyButton
            label="Link"
            text={
              typeof window !== "undefined"
                ? `${window.location.origin}/explore?project=${encodeURIComponent(runId)}&file=${encodeURIComponent(fileId)}&line=${line}`
                : ""
            }
          />
          <a target="_blank" rel="noreferrer" href={href}>
            L{line}
            <ArrowUpRight size={14} />
          </a>
        </h2>
        <motion.div
          key={doc.path}
          className="editor-host"
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          transition={{ duration: 0.16 }}
        >
          <Viewer
            source={doc.source}
            language={doc.language}
            line={line}
            path={doc.path}
            dark={dark}
          />
        </motion.div>
        <footer>
          {doc.language} · {doc.analysis.status} <span>Read only</span>
        </footer>
      </section>
      <aside className="outline-pane">
        <h2>
          Outline <small>{doc.analysis.symbols.length}</small>
        </h2>
        <label className="filter">
          <Search size={15} />
          <input
            type="search"
            aria-label="Search symbols"
            placeholder="Find a symbol"
            value={filter}
            onChange={(e) => find(e.target.value)}
          />
        </label>
        <div className="rows">
          {!items.length && (
            <p>
              {doc.analysis.status === "text"
                ? "Text view. Choose a Python or JavaScript / TypeScript file for symbols."
                : "No matching symbols"}
            </p>
          )}
          {items.map((s, i) => (
            <button
              key={i}
              title={s.kind + " · " + s.name}
              aria-pressed={line === s.start}
              onClick={() => {
                go(s.start);
                jump();
              }}
            >
              {line === s.start && (
                <motion.span
                  layoutId="explorer-sym-bar"
                  className="row-active-bar"
                  transition={{ type: "spring", stiffness: 520, damping: 34 }}
                />
              )}
              <Braces size={14} />
              <span>{s.name}</span>
              <small>{s.start}</small>
            </button>
          ))}
          {!!doc.analysis.imports.length && <h2>Imports</h2>}
          {doc.analysis.imports.map((item, i) => (
            <button
              key={i}
              title={item.text}
              onClick={() => {
                go(item.line);
                jump();
              }}
            >
              <span>{item.text}</span>
              <small>{item.line}</small>
            </button>
          ))}
        </div>
      </aside>
    </>
  );
}
