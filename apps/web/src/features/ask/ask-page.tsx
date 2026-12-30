"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { AnimatePresence, motion, useReducedMotion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
  Download,
  FileCode2,
  GitBranch,
  Layers,
  LoaderCircle,
  Moon,
  RotateCcw,
  Send,
  Sparkles,
  Sun,
} from "lucide-react";
import { currentUser, read, type Health } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import {
  CopyButton,
  KeycapButton,
  SwissLogoMark,
  SwissReveal,
  ThemeIconSwap,
} from "@/components/ui/swiss-controls";

type Job = {
  id: string;
  repository: string;
  sha: string | null;
  state: string;
  summary: {
    files: number;
    symbols: number;
    chunks: number;
  };
};

type Citation = {
  file: string;
  path: string;
  start: number;
  end: number;
  snippet: string;
  url: string;
};

type Answer = {
  draft: string;
  route: string;
  inferenceMs: number;
  results: Citation[];
};

type ChatMessage =
  | { id: string; role: "user"; text: string; mode: string }
  | {
      id: string;
      role: "assistant";
      text: string;
      answer?: Answer;
      error?: string;
    };

const MODES = [
  { id: "auto", label: "Auto" },
  { id: "explain", label: "Explain" },
  { id: "debug", label: "Debug" },
  { id: "docs", label: "Docs" },
  { id: "tests", label: "Tests" },
  { id: "calls", label: "Trace calls" },
] as const;

const STARTERS = [
  "How does this project work overall?",
  "Where is the main entry point defined?",
  "What are the core modules and how do they connect?",
];

const STAGES = [
  "Searching codebase…",
  "Tracing imports & symbols…",
  "Writing answer…",
];

const PLACEHOLDERS = [
  "Ask how this project works overall…",
  "Where is the main entry point defined?",
  "Trace how requests flow through the backend…",
  "Draft a unit test for the core module…",
];

function renderInline(line: string) {
  const parts = line.split(/(`[^`]+`|\*\*[^*]+\*\*)/g);
  return parts.map((part, i) => {
    if (part.startsWith("`") && part.endsWith("`") && part.length > 2) {
      return <code key={i}>{part.slice(1, -1)}</code>;
    }
    if (part.startsWith("**") && part.endsWith("**") && part.length > 4) {
      return <strong key={i}>{part.slice(2, -2)}</strong>;
    }
    return part;
  });
}

function FormattedAnswer({ text }: { text: string }) {
  const reduced = useReducedMotion();
  const [len, setLen] = useState(reduced ? text.length : 0);
  useEffect(() => {
    if (reduced) {
      setLen(text.length);
      return;
    }
    let frame = 0;
    const t0 = performance.now();
    const duration = Math.min(480, Math.max(160, text.length * 1.4));
    const tick = (now: number) => {
      const p = Math.min(1, (now - t0) / duration);
      setLen(Math.ceil(text.length * p));
      if (p < 1) frame = requestAnimationFrame(tick);
    };
    frame = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame);
  }, [text, reduced]);
  const visible = text.slice(0, len);
  const segments = visible.split(/(```[\s\S]*?```)/g);
  return (
    <div className="chat-answer-rich">
      {segments.map((seg, idx) => {
        if (seg.startsWith("```") && seg.endsWith("```")) {
          const inner = seg.slice(3, -3).replace(/^[a-zA-Z0-9_-]+\n/, "").trim();
          return (
            <div key={idx} className="chat-codeblock">
              <div className="chat-codeblock-bar">
                <span>snippet</span>
                <CopyButton text={inner} />
              </div>
              <pre>{inner}</pre>
            </div>
          );
        }
        const lines = seg.split("\n");
        return (
          <div key={idx} className="chat-prose">
            {lines.map((line, li) => {
              const trimmed = line.trim();
              if (!trimmed) return <div key={li} className="chat-spacer" />;
              if (/^[-*]\s+/.test(trimmed)) {
                return (
                  <div key={li} className="chat-bullet">
                    <span className="chat-bullet-dot">•</span>
                    <span>{renderInline(trimmed.replace(/^[-*]\s+/, ""))}</span>
                  </div>
                );
              }
              return <p key={li}>{renderInline(line)}</p>;
            })}
          </div>
        );
      })}
    </div>
  );
}

function SourcesDrawer({
  results,
  projectId,
  workspacePath = "/explore",
}: {
  results: Citation[];
  projectId?: string;
  workspacePath?: string;
}) {
  const [open, setOpen] = useState(false);
  return (
    <div className="chat-sources">
      <button
        type="button"
        className="chat-sources-toggle"
        aria-expanded={open}
        onClick={() => setOpen((v) => !v)}
      >
        <motion.span
          className="inline-flex"
          animate={{ rotate: open ? 180 : 0 }}
          transition={{ duration: 0.18 }}
        >
          <ChevronDown size={14} />
        </motion.span>
        Sources ({results.length})
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
            style={{ overflow: "hidden" }}
          >
            <div className="ask-evidence-grid">
              {results.map((cite, idx) => (
                <article
                  key={`${cite.file}-${cite.start}-${idx}`}
                  className="ask-cite"
                >
                  <div className="ask-cite-head">
                    <span className="ask-cite-path">
                      <FileCode2 size={13} />
                      {cite.path}
                    </span>
                    <div className="ask-cite-links">
                      <span className="ask-cite-lines">
                        L{cite.start}
                        {cite.end !== cite.start ? `–${cite.end}` : ""}
                      </span>
                      <CopyButton text={cite.snippet} />
                      {projectId && (
                        <Link
                          href={`${workspacePath}?project=${encodeURIComponent(
                            projectId,
                          )}&file=${encodeURIComponent(cite.file)}`}
                          className="ask-cite-open"
                        >
                          Open <ArrowUpRight size={12} />
                        </Link>
                      )}
                    </div>
                  </div>
                  <pre>{cite.snippet}</pre>
                </article>
              ))}
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
}

export function AskPage() {
  const { dark, toggle } = useTheme();
  const [projectId, setProjectId] = useState("");
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<string>("auto");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [stageIdx, setStageIdx] = useState(0);
  const [phIdx, setPhIdx] = useState(0);
  const [showHistory, setShowHistory] = useState(false);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const t = setInterval(() => {
      setPhIdx((i) => (i + 1) % PLACEHOLDERS.length);
    }, 3500);
    return () => clearInterval(t);
  }, []);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("project") ?? "";
    if (id) setProjectId(id);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const user = useQuery({
    queryKey: ["me"],
    queryFn: currentUser,
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => read<Health>("/health/live"),
  });
  const personal = !user.isError && user.data ? user.data : null;
  const root = personal ? "/workspace/indexes" : "/public/indexes";
  const scope = personal?.login ?? null;

  const jobs = useQuery({
    queryKey: ["indexes", scope],
    queryFn: () => read<Job[]>(root),
    enabled:
      !user.isPending &&
      !health.isPending &&
      (!health.data?.googleConfigured || !!personal),
  });

  const readyJobs = (jobs.data ?? []).filter((j) => j.state === "ready");
  const current =
    readyJobs.find((j) => j.id === projectId) ?? readyJobs[0] ?? null;
  const otherCommits = current
    ? readyJobs.filter(
        (j) => j.repository === current.repository && j.sha !== current.sha,
      )
    : [];

  const savedHistory = useQuery({
    queryKey: ["ask-history", root, current?.id],
    queryFn: () =>
      read<
        {
          id: string;
          question: string;
          task: string;
          response: Answer;
          created_at: string;
        }[]
      >(`${root}/${current!.id}/history`),
    enabled: !!current,
  });

  const clearHistory = useMutation({
    mutationFn: async () => {
      if (!current) return;
      await fetch(`/api/v1${root}/${current.id}/history`, {
        method: "DELETE",
        headers: {
          "X-RepoMind-Local": "1",
          ...(personal ? { "X-CSRF-Token": personal.csrfToken } : {}),
        },
      });
    },
    onSuccess: () => {
      savedHistory.refetch();
    },
  });

  const lastUserQuestion =
    [...messages].reverse().find((m) => m.role === "user")?.text ?? "";

  const ask = useMutation({
    mutationFn: async ({
      query,
      previous,
    }: {
      query: string;
      previous: string;
    }) => {
      if (!current) throw new Error("No indexed project selected.");
      const response = await fetch(`/api/v1${root}/${current.id}/ask`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "X-RepoMind-Local": "1",
          ...(personal ? { "X-CSRF-Token": personal.csrfToken } : {}),
        },
          body: JSON.stringify({
            query,
            mode,
            previous: previous.slice(0, 120),
            save: true,
            allow_external: true,
            base: mode === "compare" ? otherCommits[0]?.id : undefined,
          }),
        },
      );
      if (!response.ok) {
        throw new Error("Could not get an answer from the local assistant.");
      }
      const text = await response.text();
      const packet = text.split("event: answer\ndata: ")[1];
      if (!packet) throw new Error("No answer returned.");
      return JSON.parse(packet) as Answer;
    },
    onSuccess: (answer) => {
      savedHistory.refetch();
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: answer.draft,
          answer,
        },
      ]);
    },
    onError: (err) => {
      setMessages((prev) => [
        ...prev,
        {
          id: crypto.randomUUID(),
          role: "assistant",
          text: err.message,
          error: err.message,
        },
      ]);
    },
  });

  useEffect(() => {
    if (!ask.isPending) {
      setStageIdx(0);
      return;
    }
    const timer = setInterval(() => {
      setStageIdx((i) => Math.min(STAGES.length - 1, i + 1));
    }, 650);
    return () => clearInterval(timer);
  }, [ask.isPending]);

  const send = (q: string) => {
    const trimmed = q.trim();
    if (!trimmed || !current || ask.isPending) return;
    const prevQ = lastUserQuestion;
    setInput("");
    setMessages((prev) => [
      ...prev,
      { id: crypto.randomUUID(), role: "user", text: trimmed, mode },
    ]);
    ask.mutate({ query: trimmed, previous: prevQ });
  };

  return (
    <div className={dark ? "surface dark chat-layout" : "surface chat-layout"}>
      <header>
        <nav className="wrap" aria-label="Main">
          <Link href="/" className="logo">
            <SwissLogoMark>
              <Layers size={18} strokeWidth={2.4} />
            </SwissLogoMark>
            RepoMind
            <span className="logo-tag">Chat</span>
          </Link>

          <Link
            href={current ? `/?project=${encodeURIComponent(current.id)}` : "/"}
            className="navlink"
          >
            <ArrowLeft size={13} className="inline mr-1" />
            3D Map
          </Link>

          <Link
            href={
              current
                ? `${personal ? "/workspace" : "/explore"}?project=${encodeURIComponent(current.id)}`
                : personal
                  ? "/workspace"
                  : "/explore"
            }
            className="navlink"
          >
            Browse files
          </Link>

          {!personal && health.data?.googleConfigured && (
            <a
              href="/api/v1/auth/google/start?destination=/ask"
              className="navlink"
            >
              Sign in with Google
            </a>
          )}

          {(savedHistory.data?.length ?? 0) > 0 && (
            <button
              type="button"
              className="navlink"
              onClick={() => setShowHistory((v) => !v)}
            >
              History ({savedHistory.data!.length})
            </button>
          )}

          {messages.length > 0 && (
            <>
              <button
                type="button"
                className="navlink"
                onClick={() => {
                  const md = [
                    `# RepoMind Chat — ${current?.repository ?? "Repository"}`,
                    "",
                    ...messages.map((m) =>
                      m.role === "user"
                        ? `## Question (${m.mode})\n\n${m.text}\n`
                        : `### Answer\n\n${m.text}\n` +
                          (m.answer?.results.length
                            ? `\n**Sources:**\n` +
                              m.answer.results
                                .map(
                                  (c) =>
                                    `- \`${c.path}\` (L${c.start}–${c.end})\n\`\`\`\n${c.snippet}\n\`\`\``,
                                )
                                .join("\n") +
                              "\n"
                            : ""),
                    ),
                  ].join("\n");
                  const blob = new Blob([md], {
                    type: "text/markdown;charset=utf-8",
                  });
                  const url = URL.createObjectURL(blob);
                  const a = document.createElement("a");
                  a.href = url;
                  a.download = "repomind-chat.md";
                  a.click();
                  URL.revokeObjectURL(url);
                }}
                title="Export chat as Markdown"
              >
                <Download size={13} className="inline mr-1" />
                Export .md
              </button>
              <button
                type="button"
                className="navlink"
                onClick={() => setMessages([])}
                title="Start a new chat"
              >
                <RotateCcw size={13} className="inline mr-1" />
                New chat
              </button>
            </>
          )}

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
        </nav>
      </header>

      <div className="chat-subbar">
        <div className="wrap chat-subbar-inner">
          {current ? (
            <div className="chat-repo-pill">
              <GitBranch size={13} />
              <strong>{current.repository}</strong>
              <span>· {current.summary.files} files</span>
              <span>· {current.summary.symbols} symbols</span>
            </div>
          ) : (
            <span className="chat-repo-pill">
              {!personal && health.data?.googleConfigured
                ? "Sign in with Google to chat with your repositories"
                : jobs.isPending
                  ? "Loading indexed repositories…"
                  : "No indexed repository found"}
            </span>
          )}

          {readyJobs.length > 1 && (
            <select
              aria-label="Select repository"
              className="ask-repo-select"
              value={current?.id ?? ""}
              onChange={(e) => {
                setProjectId(e.target.value);
                setMessages([]);
                window.history.replaceState(
                  window.history.state,
                  "",
                  `/ask?project=${encodeURIComponent(e.target.value)}`,
                );
              }}
            >
              {readyJobs.map((j) => (
                <option key={j.id} value={j.id}>
                  {j.repository} · {j.sha?.slice(0, 7)}
                </option>
              ))}
            </select>
          )}
        </div>
      </div>

      <main className="chat-scroll">
        <AnimatePresence>
          {showHistory && (savedHistory.data?.length ?? 0) > 0 && (
            <motion.section
              className="wrap chat-container chat-history-drawer"
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: "auto" }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.22 }}
              style={{ overflow: "hidden", marginBottom: 16 }}
            >
              <div className="chat-history-head">
                <span>Saved questions ({savedHistory.data!.length})</span>
                <button
                  type="button"
                  onClick={() => clearHistory.mutate()}
                  disabled={clearHistory.isPending}
                >
                  Clear all
                </button>
              </div>
              <div className="ask-history-list">
                {savedHistory.data!.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="ask-history-item"
                    onClick={() => {
                      setMessages([
                        {
                          id: item.id + "-u",
                          role: "user",
                          text: item.question,
                          mode: item.task,
                        },
                        {
                          id: item.id + "-a",
                          role: "assistant",
                          text: item.response.draft,
                          answer: item.response,
                        },
                      ]);
                      setShowHistory(false);
                    }}
                  >
                    <span>{item.question}</span>
                    <small>{item.task}</small>
                  </button>
                ))}
              </div>
            </motion.section>
          )}
        </AnimatePresence>
        <div className="wrap chat-container">
          {messages.length === 0 ? (
            <SwissReveal className="chat-empty">
              <span className="eyebrow">
                <span className="dash" />
                Local Codebase Assistant
              </span>
              <h1>
                Chat with{" "}
                <span>
                  {current
                    ? current.repository.split("/")[1] || current.repository
                    : "your code"}
                </span>
              </h1>
              <p>
                {!personal && health.data?.googleConfigured
                  ? "Sign in with Google to import repositories and chat with your own codebase."
                  : "Ask anything about how the repository works, where features live, or how modules connect."}
              </p>
              {!personal && health.data?.googleConfigured ? (
                <div>
                  <a
                    href="/api/v1/auth/google/start?destination=/ask"
                    className="primary"
                  >
                    Sign in with Google
                  </a>
                </div>
              ) : (
                <div className="ask-starters">
                {STARTERS.map((s) => (
                  <motion.button
                    key={s}
                    type="button"
                    className="ask-starter-chip"
                    disabled={!current || ask.isPending}
                    whileHover={
                      current && !ask.isPending ? { y: -2 } : undefined
                    }
                    whileTap={
                      current && !ask.isPending ? { scale: 0.97 } : undefined
                    }
                    onClick={() => send(s)}
                  >
                    <Sparkles size={12} />
                    {s}
                  </motion.button>
                ))}
                </div>
              )}
            </SwissReveal>
          ) : (
            <div className="chat-thread" aria-live="polite">
              {messages.map((msg) =>
                msg.role === "user" ? (
                  <motion.div
                    key={msg.id}
                    className="chat-msg chat-msg--user"
                    initial={{ opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.24, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <div className="chat-bubble chat-bubble--user">
                      <span className="chat-role">You · {msg.mode}</span>
                      <p>{msg.text}</p>
                    </div>
                  </motion.div>
                ) : (
                  <motion.div
                    key={msg.id}
                    className="chat-msg chat-msg--assistant"
                    initial={{ opacity: 0, y: 12, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    transition={{ duration: 0.28, ease: [0.16, 1, 0.3, 1] }}
                  >
                    <div
                      className={
                        msg.error
                          ? "chat-bubble chat-bubble--assistant chat-bubble--error"
                          : "chat-bubble chat-bubble--assistant"
                      }
                    >
                      <div className="chat-bubble-head">
                        <span className="chat-role">RepoMind</span>
                        <div className="inline-flex items-center gap-2">
                          {msg.answer && (
                            <span className="ask-answer-meta">
                              {(msg.answer.inferenceMs / 1000).toFixed(1)}s
                            </span>
                          )}
                          {!msg.error && <CopyButton text={msg.text} />}
                        </div>
                      </div>
                      <FormattedAnswer text={msg.text} />

                      {msg.answer && msg.answer.results.length > 0 && (
                        <SourcesDrawer
                          results={msg.answer.results}
                          projectId={current?.id}
                          workspacePath={personal ? "/workspace" : "/explore"}
                        />
                      )}
                    </div>
                  </motion.div>
                ),
              )}

              {ask.isPending && (
                <motion.div
                  className="chat-msg chat-msg--assistant"
                  initial={{ opacity: 0, y: 8 }}
                  animate={{ opacity: 1, y: 0 }}
                >
                  <div className="chat-bubble chat-bubble--assistant chat-bubble--pending">
                    <LoaderCircle size={15} className="animate-spin" />
                    <AnimatePresence mode="wait">
                      <motion.span
                        key={stageIdx}
                        initial={{ opacity: 0, y: 4 }}
                        animate={{ opacity: 1, y: 0 }}
                        exit={{ opacity: 0, y: -4 }}
                        transition={{ duration: 0.16 }}
                      >
                        {STAGES[stageIdx]}
                      </motion.span>
                    </AnimatePresence>
                  </div>
                </motion.div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </main>

      <footer className="chat-dock">
        <div className="wrap chat-container">
          <div className="ask-modes" role="group" aria-label="Question mode">
            {[
              ...MODES,
              ...(otherCommits.length > 0
                ? ([{ id: "compare", label: "Compare" }] as const)
                : []),
            ].map((m) => (
              <button
                key={m.id}
                type="button"
                aria-pressed={mode === m.id}
                className={
                  mode === m.id ? "ask-mode-btn active" : "ask-mode-btn"
                }
                onClick={() => setMode(m.id)}
              >
                {mode === m.id && (
                  <motion.span
                    layoutId="ask-mode-pill"
                    className="ask-mode-pill-bg"
                    transition={{ type: "spring", stiffness: 520, damping: 34 }}
                  />
                )}
                <span className="ask-mode-label">{m.label}</span>
              </button>
            ))}
          </div>

          <form
            className="ask-form"
            onSubmit={(e) => {
              e.preventDefault();
              send(input);
            }}
          >
            <input
              type="text"
              aria-label="Ask a question about the repository"
              placeholder={
                current ? PLACEHOLDERS[phIdx] : "Import a repository first…"
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!current || ask.isPending}
            />
            <KeycapButton
              type="submit"
              disabled={!current || !input.trim() || ask.isPending}
            >
              <motion.span
                className="inline-flex"
                animate={
                  input.trim() && !ask.isPending
                    ? { x: [0, 2, 0] }
                    : { x: 0 }
                }
                transition={{ duration: 0.3 }}
              >
                <Send size={14} />
              </motion.span>
              Send
            </KeycapButton>
          </form>
        </div>
      </footer>
    </div>
  );
}
