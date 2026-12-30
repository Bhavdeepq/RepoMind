"use client";

import { useRef, useState } from "react";
import Link from "next/link";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  ArrowRight,
  ArrowUpRight,
  ChevronRight,
  GitFork,
  Layers,
  Moon,
  Server,
  ShieldCheck,
  Sun,
  X,
} from "lucide-react";
import { currentUser, read, signOut, type Health } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { Access } from "./access";
import { Architecture } from "./architecture";
import {
  BracketButton,
  KeycapAnchor,
  KeycapButton,
  KeycapLink,
  SwissCard,
  SwissLogoMark,
  SwissReveal,
  ThemeIconSwap,
} from "./ui/swiss-controls";

export function Home({ dashboard = false }: { dashboard?: boolean }) {
  const { dark, toggle } = useTheme();
  const [panel, setPanel] = useState<"setup" | "design">("setup");
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => read<Health>("/health/live"),
    retry: (count) => process.env.NODE_ENV !== "test" && count < 2,
    retryDelay: 1500,
    refetchInterval: 30000,
  });
  const user = useQuery({
    queryKey: ["me"],
    queryFn: currentUser,
    retry: (count) => process.env.NODE_ENV !== "test" && count < 2,
    retryDelay: 1500,
    refetchInterval: 60000,
  });
  const logout = useMutation({
    mutationFn: signOut,
    onSuccess: () => {
      client.clear();
      window.location.replace("/");
    },
  });
  const open = (tab: "setup" | "design") => {
    setPanel(tab);
    dialog.current?.showModal();
  };
  const configured = health.data?.githubConfigured && !health.isError;
  const googleConfigured = health.data?.googleConfigured && !health.isError;
  const signedIn = !user.isError && user.data;
  const githubLink = configured && !user.isError;

  return (
    <div
      className={dark ? "surface dark" : "surface"}
      onPointerMove={(e) => {
        e.currentTarget.style.setProperty("--mx", `${e.clientX}px`);
        e.currentTarget.style.setProperty("--my", `${e.clientY}px`);
      }}
    >
      <header>
        <nav className="wrap" aria-label="Main">
          <Link href="/" className="logo">
            <SwissLogoMark>
              <Layers size={18} strokeWidth={2.4} />
            </SwissLogoMark>
            RepoMind
          </Link>
          <a className="navlink" href="#guide">
            How it works
          </a>
          {health.data?.localPublicIndex && (
            <Link className="navlink" href="/ask">
              Ask AI
            </Link>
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
          {signedIn ? (
            <>
              {health.data?.localPublicIndex && (
                <KeycapLink variant="surface" href="/workspace">
                  My workspace <ArrowUpRight size={15} />
                </KeycapLink>
              )}
              <KeycapButton
                variant="surface"
                disabled={logout.isPending}
                onClick={() => logout.mutate(signedIn.csrfToken)}
              >
                Sign out
              </KeycapButton>
            </>
          ) : googleConfigured ? (
            <KeycapAnchor
              variant="surface"
              href="/api/v1/auth/google/start?destination=/"
            >
              Sign in with Google <ArrowUpRight size={15} />
            </KeycapAnchor>
          ) : githubLink ? (
            <KeycapAnchor variant="surface" href="/api/v1/auth/github/start">
              Sign in <ArrowUpRight size={15} />
            </KeycapAnchor>
          ) : health.data?.localPublicIndex ? (
            <KeycapLink variant="surface" href="/explore">
              My projects <ArrowUpRight size={15} />
            </KeycapLink>
          ) : (
            <KeycapButton variant="surface" onClick={() => open("setup")}>
              Get started
            </KeycapButton>
          )}
        </nav>
      </header>
      {logout.isError && (
        <p role="alert" className="wrap">
          {logout.error.message}
        </p>
      )}
      {dashboard && signedIn ? (
        <Access user={signedIn} local={health.data?.localPublicIndex} />
      ) : (
        <main className="wrap">
          {(health.isPending || user.isPending) && !dashboard ? (
            <section className="atlas empty" aria-label="Loading">
              <div className="project-copy" style={{ textAlign: "center" }}>
                <span className="atlas-owner" style={{ justifyContent: "center" }}>
                  Connecting to RepoMind…
                </span>
              </div>
            </section>
          ) : health.data?.localPublicIndex ? (
            <Architecture
              personal={signedIn || undefined}
              requireAuth={!!googleConfigured && !signedIn}
            />
          ) : (
            <section className="hero">
              <SwissReveal className="intro">
                <span className="eyebrow">
                  <span className="dash" />
                  00 · Repository explorer
                </span>
                <h1>
                  See how your
                  <br />
                  code connects<span>.</span>
                </h1>
                <p>
                  Start with read-only GitHub access. Review which repositories
                  RepoMind can see before sharing any source code.
                </p>
                {dashboard && !user.isPending && (
                  <p role="alert">Sign in to open your workspace.</p>
                )}
                <div className="actions">
                  {signedIn ? (
                    <KeycapAnchor href="/dashboard" indexTag="01">
                      Open workspace <ArrowRight size={17} />
                    </KeycapAnchor>
                  ) : githubLink ? (
                    <KeycapAnchor
                      href="/api/v1/auth/github/start"
                      indexTag="01"
                    >
                      <GitFork size={18} />
                      Continue with GitHub
                    </KeycapAnchor>
                  ) : (
                    <KeycapButton onClick={() => open("setup")} indexTag="01">
                      <GitFork size={18} />
                      Set up GitHub
                    </KeycapButton>
                  )}
                  <BracketButton onClick={() => open("design")}>
                    Quick guide <ChevronRight size={15} />
                  </BracketButton>
                </div>
              </SwissReveal>

              <SwissReveal delay={0.08} className="hero-spec">
                <div className="hero-spec-head">
                  <span>FIG. 01 // ARCHITECTURE</span>
                  <span className="hero-spec-badge">READ-ONLY</span>
                </div>
                <div className="hero-spec-grid">
                  <div className="hero-spec-cell">
                    <span>01 · Parser</span>
                    <strong>Tree-sitter AST</strong>
                  </div>
                  <div className="hero-spec-cell">
                    <span>02 · Retrieval</span>
                    <strong>BM25 + MiniLM</strong>
                  </div>
                  <div className="hero-spec-cell">
                    <span>03 · Graph</span>
                    <strong>2-Hop Static</strong>
                  </div>
                  <div className="hero-spec-cell">
                    <span>04 · Inference</span>
                    <strong>Local Safetensors</strong>
                  </div>
                </div>
                <div className="hero-spec-foot">
                  <span>SOURCE-VERIFIED EXCERPTS</span>
                  <span>ZERO API SPEND</span>
                </div>
              </SwissReveal>
            </section>
          )}
          <section
            id="guide"
            className="journey"
            aria-label="How to get started"
          >
            <div className="journey-heading">
              <span>QUICK START</span>
              <h2>Start exploring.</h2>
              <p>Three small steps to seeing the whole picture.</p>
            </div>
            <SwissCard delay={0.04} className="journey-step">
              <span>01 // SELECT</span>
              <h3>Choose a project</h3>
              <p>
                Paste a public GitHub link. We’ll organize its files for you.
              </p>
            </SwissCard>
            <SwissCard delay={0.1} className="journey-step">
              <span>02 // TRACE</span>
              <h3>Explore the connections</h3>
              <p>Follow the visual map to see how different files relate.</p>
            </SwissCard>
            <SwissCard delay={0.16} className="journey-step">
              <span>03 // VERIFY</span>
              <h3>Ask a question</h3>
              <p>
                Ask a question in your own words and check the linked source.
              </p>
            </SwissCard>
          </section>
          <section className="status" aria-label="Connection status">
            <div>
              <Server />
              <div>
                <h2>Local service</h2>
                <span role="status">
                  <i
                    className={
                      health.isError ? "warn" : health.data ? "ok" : ""
                    }
                  />
                  {health.isError
                    ? "Unavailable"
                    : health.data
                      ? "Connected"
                      : "Checking…"}
                </span>
              </div>
            </div>
            <div>
              <GitFork />
              <div>
                <h2>GitHub sign-in</h2>
                <button onClick={() => open("setup")}>
                  {health.isError
                    ? "Check setup"
                    : health.isPending
                      ? "Checking…"
                      : configured
                        ? "Configured"
                        : health.data?.localPublicIndex
                          ? "Optional"
                          : "Setup required"}
                  <ArrowUpRight size={14} />
                </button>
              </div>
            </div>
            <div>
              <ShieldCheck />
              <div>
                <h2>Repository access</h2>
                <span>
                  {signedIn
                    ? "Read-only"
                    : health.data?.localPublicIndex
                      ? "Public only"
                      : "No active connection"}
                </span>
              </div>
            </div>
          </section>
          <footer className="site-footer">
            <span>RepoMind · Read-only public GitHub analysis</span>
            <span>
              Google Sign-In isolates your workspace ·{" "}
              <Link href="/privacy" style={{ color: "var(--accent)" }}>
                Privacy Policy
              </Link>
            </span>
          </footer>
        </main>
      )}
      <dialog ref={dialog} aria-labelledby="dialog-heading">
        <button
          aria-label="Close"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X size={18} />
        </button>
        <span className="eyebrow">RepoMind</span>
        {panel === "setup" ? (
          <>
            <h2 id="dialog-heading">GitHub setup</h2>
            <p>
              Use a GitHub App with read-only Contents permission. Install it
              only on repositories you select.
            </p>
            <ol>
              <li>
                Set the callback URL to your app origin followed by{" "}
                <code>/api/v1/auth/github/callback</code>.
              </li>
              <li>
                Set <code>GITHUB_CLIENT_ID</code> and{" "}
                <code>GITHUB_CLIENT_SECRET</code> in the local server
                environment. Keep the secret out of the browser.
              </li>
              <li>
                Restart the API and refresh this page. Sign in to verify access.
              </li>
            </ol>
            <KeycapButton
              onClick={() => {
                health.refetch();
                user.refetch();
                dialog.current?.close();
              }}
            >
              Recheck connection <ArrowRight size={16} />
            </KeycapButton>
          </>
        ) : (
          <>
            <h2 id="dialog-heading">How RepoMind works</h2>
            <p>
              Start with a public GitHub project. You can explore without
              signing in.
            </p>
            <ol>
              <li>
                Choose Import and enter the project name, such as{" "}
                <code>pallets/click</code>.
              </li>
              <li>Select a folder on the map to see its files.</li>
              <li>
                Choose Search or ask, select Ask about code and type a question.
                Open a source link to check the answer.
              </li>
            </ol>
          </>
        )}
      </dialog>
    </div>
  );
}
