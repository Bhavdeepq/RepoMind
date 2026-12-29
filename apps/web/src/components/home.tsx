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
import { Access } from "./access";
import { Architecture } from "./architecture";

export function Home({ dashboard = false }: { dashboard?: boolean }) {
  const [light, toggle] = useState(false);
  const [panel, setPanel] = useState<"setup" | "design">("setup");
  const dialog = useRef<HTMLDialogElement>(null);
  const client = useQueryClient();
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => read<Health>("/health/live"),
    refetchInterval: 30000,
  });
  const user = useQuery({
    queryKey: ["me"],
    queryFn: currentUser,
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
  const signedIn = !user.isError && user.data;
  const githubLink = configured && !user.isError;
  return (
    <div className={light ? "surface light" : "surface"}>
      <header>
        <nav className="wrap" aria-label="Main">
          <Link href="/" className="logo">
            <Layers size={29} strokeWidth={2.5} />
            RepoMind
          </Link>
          <a className="navlink" href="#guide">
            How it works
          </a>
          <button
            className="theme"
            aria-label={light ? "Use dark theme" : "Use light theme"}
            onClick={() => toggle(!light)}
          >
            {light ? <Moon size={18} /> : <Sun size={18} />}
          </button>
          {signedIn ? (
            <button
              className="outline"
              disabled={logout.isPending}
              onClick={() => logout.mutate(signedIn.csrfToken)}
            >
              Sign out
            </button>
          ) : githubLink ? (
            <a className="outline" href="/api/v1/auth/github/start">
              Sign in <ArrowUpRight size={15} />
            </a>
          ) : health.data?.localPublicIndex ? (
            <Link className="outline" href="/explore">
              My projects <ArrowUpRight size={15} />
            </Link>
          ) : (
            <button className="outline" onClick={() => open("setup")}>
              Get started
            </button>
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
          <section className="hero">
            <div className="intro">
              <span className="eyebrow">
                <span className="dash" />
                Repository explorer
              </span>
              <h1>
                See how your
                <br />
                code connects<span>.</span>
              </h1>
              <p>
                {health.data?.localPublicIndex
                  ? "Explore a GitHub project, see how its files fit together and ask questions in your own words."
                  : "Start with read-only GitHub access. Review which repositories RepoMind can see before sharing any source code."}
              </p>
              {dashboard && !user.isPending && (
                <p role="alert">Sign in to open your workspace.</p>
              )}
              <div className="actions">
                {health.data?.localPublicIndex ? (
                  <Link className="primary" href="/explore">
                    Explore a repository <ArrowRight size={18} />
                  </Link>
                ) : signedIn ? (
                  <a className="primary" href="/dashboard">
                    Open workspace <ArrowRight size={18} />
                  </a>
                ) : githubLink ? (
                  <a className="primary" href="/api/v1/auth/github/start">
                    <GitFork size={20} />
                    Continue with GitHub
                  </a>
                ) : (
                  <button className="primary" onClick={() => open("setup")}>
                    <GitFork size={20} />
                    Set up GitHub
                  </button>
                )}
                <button className="textbutton" onClick={() => open("design")}>
                  Quick guide <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <Architecture enabled={!!health.data?.localPublicIndex} />
          </section>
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
            <div className="journey-step">
              <span>01</span>
              <h3>Choose a project</h3>
              <p>
                Choose any public GitHub project. We’ll organize its files for
                you.
              </p>
            </div>
            <div className="journey-step">
              <span>02</span>
              <h3>Explore the connections</h3>
              <p>Follow the visual map to see how different files relate.</p>
            </div>
            <div className="journey-step">
              <span>03</span>
              <h3>Ask a question</h3>
              <p>
                Ask a question in your own words and check the linked source.
              </p>
            </div>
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
        </main>
      )}
      <dialog ref={dialog} aria-labelledby="dialog-heading">
        <button
          aria-label="Close"
          className="close"
          onClick={() => dialog.current?.close()}
        >
          <X size={20} />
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
            <button
              className="primary"
              onClick={() => {
                health.refetch();
                user.refetch();
                dialog.current?.close();
              }}
            >
              Recheck connection <ArrowRight size={16} />
            </button>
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
              <li>Open Repository graph to see which files work together.</li>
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
