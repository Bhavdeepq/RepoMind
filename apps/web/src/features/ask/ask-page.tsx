"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery } from "@tanstack/react-query";
import { motion } from "motion/react";
import {
  ArrowLeft,
  ArrowUpRight,
  ChevronDown,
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
import { read } from "@/lib/api";
import {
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

export function AskPage() {
  const [dark, setDark] = useState(false);
  const [projectId, setProjectId] = useState("");
  const [input, setInput] = useState("");
  const [mode, setMode] = useState<string>("auto");
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const bottomRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const id = new URLSearchParams(window.location.search).get("project") ?? "";
    if (id) setProjectId(id);
  }, []);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const jobs = useQuery({
    queryKey: ["indexes", null],
    queryFn: () => read<Job[]>("/public/indexes"),
  });

  const readyJobs = (jobs.data ?? []).filter((j) => j.state === "ready");
  const current =
    readyJobs.find((j) => j.id === projectId) ?? readyJobs[0] ?? null;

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
      const response = await fetch(
        `/api/v1/public/indexes/${current.id}/ask`,
        {
          method: "POST",
          headers: {
            "Content-Type": "application/json",
            "X-RepoMind-Local": "1",
          },
          body: JSON.stringify({
            query,
            mode,
            previous: previous.slice(0, 120),
            save: false,
            allow_external: true,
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
                ? `/explore?project=${encodeURIComponent(current.id)}`
                : "/explore"
            }
            className="navlink"
          >
            Browse files
          </Link>

          {messages.length > 0 && (
            <button
              type="button"
              className="navlink"
              onClick={() => setMessages([])}
              title="Start a new chat"
            >
              <RotateCcw size={13} className="inline mr-1" />
              New chat
            </button>
          )}

          <button
            className="theme"
            aria-label={dark ? "Use light theme" : "Use dark theme"}
            onClick={() => setDark(!dark)}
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
              {jobs.isPending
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
                Ask anything about how the repository works, where features live,
                or how modules connect. Follow-up questions stay in context.
              </p>
              <div className="ask-starters">
                {STARTERS.map((s) => (
                  <motion.button
                    key={s}
                    type="button"
                    className="ask-starter-chip"
                    disabled={!current || ask.isPending}
                    whileHover={current && !ask.isPending ? { y: -2 } : undefined}
                    whileTap={current && !ask.isPending ? { scale: 0.97 } : undefined}
                    onClick={() => send(s)}
                  >
                    <Sparkles size={12} />
                    {s}
                  </motion.button>
                ))}
              </div>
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
                        {msg.answer && (
                          <span className="ask-answer-meta">
                            {(msg.answer.inferenceMs / 1000).toFixed(1)}s
                          </span>
                        )}
                      </div>
                      <div className="chat-answer-text">{msg.text}</div>

                      {msg.answer && msg.answer.results.length > 0 && (
                        <details className="chat-sources">
                          <summary>
                            <ChevronDown size={14} />
                            Sources ({msg.answer.results.length})
                          </summary>
                          <div className="ask-evidence-grid">
                            {msg.answer.results.map((cite, idx) => (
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
                                      {cite.end !== cite.start
                                        ? `–${cite.end}`
                                        : ""}
                                    </span>
                                    {current && (
                                      <Link
                                        href={`/explore?project=${encodeURIComponent(
                                          current.id,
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
                        </details>
                      )}
                    </div>
                  </motion.div>
                ),
              )}

              {ask.isPending && (
                <div className="chat-msg chat-msg--assistant">
                  <div className="chat-bubble chat-bubble--assistant chat-bubble--pending">
                    <LoaderCircle size={15} className="animate-spin" />
                    <span>Reading repository &amp; writing answer…</span>
                  </div>
                </div>
              )}
              <div ref={bottomRef} />
            </div>
          )}
        </div>
      </main>

      <footer className="chat-dock">
        <div className="wrap chat-container">
          <div className="ask-modes" role="group" aria-label="Question mode">
            {MODES.map((m) => (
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
                current
                  ? `Message ${current.repository}…`
                  : "Import a repository first…"
              }
              value={input}
              onChange={(e) => setInput(e.target.value)}
              disabled={!current || ask.isPending}
            />
            <KeycapButton
              type="submit"
              disabled={!current || !input.trim() || ask.isPending}
            >
              <Send size={14} />
              Send
            </KeycapButton>
          </form>
        </div>
      </footer>
    </div>
  );
}
