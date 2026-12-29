import { useState, useEffect } from "react";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import { ArrowUpRight, ArrowRight, GitBranch, Files, Sparkles } from "lucide-react";
import { read } from "@/lib/api";
import { busy, change } from "@/lib/imports";
import type { GraphData } from "@/features/explorer/repository-graph";
import { Graph3D } from "@/features/explorer/graph-3d";
import { KeycapButton, SwissReveal } from "./ui/swiss-controls";

type Job = {
  id: string;
  repository: string;
  state: string;
  processed: number;
  total: number;
  error: string | null;
};
export function Architecture() {
  const [target, setTarget] = useState("");
  const [repo, edit] = useState("");
  const [file, select] = useState("");
  useEffect(() => {
    setTarget(new URLSearchParams(location.search).get("project") ?? "");
  }, []);
  const jobs = useQuery({
    queryKey: ["indexes", null],
    queryFn: () => read<Job[]>("/public/indexes"),
    refetchInterval: (q) => (q.state.data?.some(busy) ? 1000 : 5000),
  });
  const action = useMutation({
    mutationFn: (repository: string) =>
      change({ repository }, "/public/indexes"),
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
  const picked = jobs.data?.find((j) => j.id === target);
  const latest = picked ?? jobs.data?.[0];
  const job =
    latest?.state === "ready"
      ? latest
      : jobs.data?.find((j) => j.state === "ready");
  const loading = action.isPending || !!(latest && busy(latest));
  const graph = useQuery({
    queryKey: ["graph", "/public/indexes", job?.id],
    queryFn: () => read<GraphData>("/public/indexes/" + job!.id + "/graph"),
    enabled: !!job,
  });
  const data = graph.data;
  const current = data?.nodes.find((n) => n.id === file);
  const [owner, name] = (job?.repository ?? "").split("/");
  const askUrl = "/ask?project=" + job?.id;
  const exploreUrl = "/explore?project=" + job?.id;
  return (
    <section
      className={"atlas" + (!job ? " empty" : "")}
      aria-label="Your repository"
    >
      <SwissReveal className="project-copy">
        <div className="atlas-owner">
          <GitBranch size={16} />
          {owner || "Public GitHub projects"}
        </div>
        <h1>
          {name?.toLowerCase() === "repomind"
            ? "RepoMind"
            : name || "Map your code"}
          <span>.</span>
        </h1>
        {job && data ? (
          <p className="atlas-count">
            {data.nodes.length} files <span> / </span> {data.edges.length}{" "}
            connections
          </p>
        ) : (
          <p>
            {jobs.isPending
              ? "Finding projects…"
              : job
                ? "Drawing your map…"
                : "Paste a project link to see how the files fit together."}
          </p>
        )}
        {job && (
          <>
            <a className="atlas-link" href={askUrl}>
              Ask a question <ArrowUpRight size={17} />
            </a>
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
              <a
                className="atlas-link"
                href={exploreUrl + "&file=" + encodeURIComponent(file)}
              >
                Open selected file <ArrowUpRight size={16} />
              </a>
            )}
          </>
        )}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            action.mutate(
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
              required
              id="repo-url"
              value={repo}
              onChange={(e) => edit(e.target.value)}
              placeholder="GitHub link or owner/repo"
            />
            <KeycapButton type="submit" disabled={loading || !repo.trim()}>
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
                  onClick={() => action.mutate(sample)}
                >
                  <Sparkles size={12} />
                  {sample}
                </motion.button>
              ),
            )}
          </div>
        )}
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
