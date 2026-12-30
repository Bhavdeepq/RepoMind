import { useState, useEffect, useRef } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion } from "motion/react";
import {
  ArrowUpRight,
  ArrowRight,
  CheckCircle2,
  GitBranch,
  Files,
  MessageSquare,
  Sparkles,
} from "lucide-react";
import { read } from "@/lib/api";
import { busy, change } from "@/lib/imports";
import type { GraphData } from "@/features/explorer/repository-graph";
import { Graph3D } from "@/features/explorer/graph-3d";
import {
  AnimatedNumber,
  KeycapAnchor,
  KeycapButton,
  SwissReveal,
} from "./ui/swiss-controls";

type Job = {
  id: string;
  repository: string;
  state: string;
  processed: number;
  total: number;
  error: string | null;
};
export function Architecture({
  personal,
  requireAuth = false,
}: {
  personal?: { login: string; csrfToken: string };
  requireAuth?: boolean;
} = {}) {
  const root = personal ? "/workspace/indexes" : "/public/indexes";
  const scope = personal?.login ?? null;
  const [target, setTarget] = useState("");
  const [repo, edit] = useState("");
  const [file, select] = useState("");
  const [celebrate, setCelebrate] = useState(false);
  const wasLoading = useRef(false);
  useEffect(() => {
    setTarget(new URLSearchParams(location.search).get("project") ?? "");
  }, []);
  const jobs = useQuery({
    queryKey: ["indexes", scope],
    queryFn: () => read<Job[]>(root),
    enabled: !requireAuth,
    refetchInterval: (q) => (q.state.data?.some(busy) ? 400 : 5000),
  });
  const startImport = (repository: string) => {
    if (requireAuth) {
      window.location.assign("/api/v1/auth/google/start?destination=/");
      return;
    }
    action.mutate(repository);
  };
  const action = useMutation({
    mutationFn: (repository: string) =>
      change({ repository }, root, personal?.csrfToken),
    onSuccess: (id) => {
      setTarget(id);
      select("");
      edit("");
      window.history.replaceState(
        window.history.state,
        "",
        "/?project=" + encodeURIComponent(id),
      );
      jobs.refetch();
    },
  });
  const readyJobs = (jobs.data ?? []).filter((j) => j.state === "ready");
  const picked = jobs.data?.find((j) => j.id === target);
  const latest = picked ?? jobs.data?.[0];
  const job = latest?.state === "ready" ? latest : readyJobs[0];
  const loading = action.isPending || !!(latest && busy(latest));
  const pct =
    latest?.total && busy(latest)
      ? Math.max(8, Math.min(100, Math.round((latest.processed / latest.total) * 100)))
      : loading
        ? 18
        : 0;
  const graph = useQuery({
    queryKey: ["graph", root, job?.id],
    queryFn: () => read<GraphData>(root + "/" + job!.id + "/graph"),
    enabled: !!job,
  });
  const data = graph.data;
  const current = data?.nodes.find((n) => n.id === file);
  const preview = useQuery({
    queryKey: ["preview-file", root, job?.id, current?.id],
    queryFn: () =>
      read<{ path: string; language: string; source: string }>(
        `${root}/${job!.id}/files/${current!.id}`,
      ),
    enabled: !!job && !!current,
  });

  useEffect(() => {
    if (wasLoading.current && !loading && job) {
      setCelebrate(true);
      const t = setTimeout(() => setCelebrate(false), 3200);
      return () => clearTimeout(t);
    }
    wasLoading.current = loading;
  }, [loading, job]);
  const [owner, name] = (job?.repository ?? "").split("/");
  const askUrl =
    "/ask?project=" + job?.id + (personal ? "&scope=workspace" : "");
  const exploreUrl = (personal ? "/workspace?project=" : "/explore?project=") + job?.id;
  return (
    <section
      className={"atlas" + (!job ? " empty" : "")}
      aria-label="Your repository"
    >
      <SwissReveal className="project-copy">
        <div className="atlas-owner">
          <GitBranch size={16} />
          {owner ||
            (personal ? `${personal.login} · Workspace` : "Public GitHub projects")}
          {readyJobs.length > 1 && (
            <select
              aria-label="Switch indexed project"
              className="atlas-switcher"
              value={job?.id ?? ""}
              onChange={(e) => {
                const next = e.target.value;
                setTarget(next);
                select("");
                window.history.replaceState(
                  window.history.state,
                  "",
                  "/?project=" + encodeURIComponent(next),
                );
              }}
            >
              {readyJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.repository}
                </option>
              ))}
            </select>
          )}
        </div>
        <h1>
          {name?.toLowerCase() === "repomind"
            ? "RepoMind"
            : name || "Map your code"}
          <span>.</span>
        </h1>
        {job && data ? (
          <p className="atlas-count">
            <AnimatedNumber value={data.nodes.length} /> files{" "}
            <span> / </span> <AnimatedNumber value={data.edges.length} />{" "}
            connections
          </p>
        ) : (
          <p>
            {requireAuth
              ? "Sign in with Google to map any public GitHub repository."
              : jobs.isPending
                ? "Finding projects…"
                : job
                  ? "Drawing your map…"
                  : "Paste a project link to see how the files fit together."}
          </p>
        )}
        {job && (
          <>
            <div className="atlas-cta">
              <KeycapAnchor href={askUrl} variant="surface">
                <MessageSquare size={16} style={{ color: "var(--accent)" }} />
                Ask a question <ArrowUpRight size={16} />
              </KeycapAnchor>
            </div>
            {data && (
              <label className="atlas-file">
                <Files size={16} />
                <select
                  aria-label="Find a file"
                  value={current?.id ?? ""}
                  onChange={(e) => select(e.target.value)}
                >
                  <option value="">Find a file</option>
                  {data.nodes.map((n) => (
                    <option value={n.id} key={n.id}>
                      {n.path}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {current && (
              <>
                <a
                  className="atlas-link"
                  href={exploreUrl + "&file=" + encodeURIComponent(file)}
                >
                  Open selected file <ArrowUpRight size={16} />
                </a>
                <AnimatePresence>
                  {preview.data && (
                    <motion.aside
                      key={preview.data.path}
                      className="atlas-preview"
                      initial={{ opacity: 0, height: 0 }}
                      animate={{ opacity: 1, height: "auto" }}
                      exit={{ opacity: 0, height: 0 }}
                      transition={{ duration: 0.22, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <div className="atlas-preview-head">
                        <span>{preview.data.path}</span>
                        <small>{preview.data.language}</small>
                      </div>
                      <pre>
                        {preview.data.source.split("\n").slice(0, 8).join("\n")}
                      </pre>
                    </motion.aside>
                  )}
                </AnimatePresence>
              </>
            )}
          </>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            startImport(
              repo
                .trim()
                .replace(/^https?:\/\/github\.com\//i, "")
                .replace(/\/$/, "")
                .replace(/\.git$/i, ""),
            );
          }}
        >
          <label htmlFor="repo-url">
            {job ? "Import another project" : "Import a project"}
          </label>
          <div>
            <input
              required={!requireAuth}
              id="repo-url"
              value={repo}
              onChange={(e) => edit(e.target.value)}
              placeholder="GitHub link or owner/repo"
            />
            <KeycapButton
              type="submit"
              disabled={loading || (!requireAuth && !repo.trim())}
            >
              Import <ArrowRight size={15} />
            </KeycapButton>
          </div>
        </form>
        {!job && (
          <div className="atlas-samples" aria-label="Sample repositories">
            {["pallets/click", "axios/axios", "sindresorhus/ky"].map(
              (sample) => (
                <motion.button
                  key={sample}
                  type="button"
                  className="ask-starter-chip"
                  disabled={loading}
                  whileHover={loading ? undefined : { y: -2 }}
                  whileTap={loading ? undefined : { scale: 0.97 }}
                  onClick={() => startImport(sample)}
                >
                  <Sparkles size={12} />
                  {sample}
                </motion.button>
              ),
            )}
          </div>
        )}
        {loading && (
          <div className="atlas-progress" aria-hidden="true">
            <motion.div
              className="atlas-progress-bar"
              initial={{ scaleX: 0 }}
              animate={{ scaleX: pct / 100 }}
              transition={{ duration: 0.35, ease: [0.16, 1, 0.3, 1] }}
            />
          </div>
        )}
        <AnimatePresence>
          {celebrate && (
            <motion.div
              className="atlas-ready-badge"
              initial={{ opacity: 0, y: 6, scale: 0.95 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: -4 }}
            >
              <CheckCircle2 size={14} />
              Indexed &amp; ready to explore
            </motion.div>
          )}
        </AnimatePresence>
        <div aria-live="polite">
          {loading
            ? "Mapping your project… " +
              (latest?.total && busy(latest)
                ? latest.processed + " / " + latest.total
                : "")
            : (action.error?.message ??
              (jobs.isError
                ? "Could not load projects."
                : graph.isError
                  ? "Could not load the map."
                  : latest && latest.state !== "ready"
                    ? latest.error || "Import stopped. Try again."
                    : ""))}
        </div>
      </SwissReveal>
      {data && data.nodes.length > 0 ? (
        <SwissReveal delay={0.08}>
          <Graph3D
            key={job!.id}
            data={data}
            current={current?.path ?? ""}
            onSelect={select}
          />
        </SwissReveal>
      ) : data ? (
        <p>No supported files found.</p>
      ) : null}
    </section>
  );
}
