"use client";

import { useEffect, useRef, useState } from "react";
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
import { Stack } from "./stack";

export function Home({ dashboard = false }: { dashboard?: boolean }) {
  const [light, toggle] = useState(false);
  const [palette, setPalette] = useState("cobalt");
  useEffect(() => {
    const stored = localStorage.getItem("repomind-palette");
    if (stored && ["moss", "copper", "cobalt"].includes(stored))
      setPalette(stored);
  }, []);
  useEffect(() => {
    document.documentElement.dataset.palette = palette;
    localStorage.setItem("repomind-palette", palette);
  }, [palette]);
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
          <button className="navlink" onClick={() => open("design")}>
            Architecture
          </button>
          <button className="navlink" onClick={() => open("setup")}>
            Setup
          </button>
          <label className="palette-picker">
            Color
            <select
              aria-label="Color palette"
              value={palette}
              onChange={(e) => setPalette(e.target.value)}
            >
              <option value="moss">Moss & Lime</option>
              <option value="copper">Midnight & Copper</option>
              <option value="cobalt">Ink & Cobalt</option>
            </select>
          </label>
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
          ) : (
            <button className="outline" onClick={() => open("setup")}>
              {health.data?.localPublicIndex ? "GitHub setup" : "Get started"}{" "}
              <ArrowUpRight size={15} />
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
                <span className="dash" />A clearer view of your code
              </span>
              <h1>
                Every codebase
                <br />
                has a story<span>.</span>
              </h1>
              <p>
                {health.data?.localPublicIndex
                  ? "Find your way around any public repository. See how the pieces connect, ask questions, and follow every answer back to the code."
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
                  How it works <ChevronRight size={16} />
                </button>
              </div>
            </div>
            <div className="illustration">
              <span className="art-label art-label-top">
                01 / THE BIG PICTURE
              </span>
              <Stack />
              <span className="art-label art-label-bottom">
                A LITTLE CLARITY GOES A LONG WAY ↗
              </span>
            </div>
          </section>
          <section className="journey" aria-label="How to get started">
            <div className="journey-heading">
              <span>THE SIMPLE VERSION</span>
              <h2>From unfamiliar to understood.</h2>
              <p>Three small steps to seeing the whole picture.</p>
            </div>
            <div className="journey-step">
              <span>01</span>
              <h3>Bring a repository</h3>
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
              <h3>Ask away</h3>
              <p>
                Ask a question in your own words and check the linked source.
              </p>
            </div>
          </section>
          <section className="status" aria-label="Connection status">
            <div>
              <Server />
              <div>
                <h2>API service</h2>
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
                <h2>GitHub App</h2>
                <button onClick={() => open("setup")}>
                  {health.isError
                    ? "Check setup"
                    : health.isPending
                      ? "Checking…"
                      : configured
                        ? "Configured"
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
              The desktop explorer indexes public GitHub snapshots. GitHub
              sign-in is separate and only lists granted repository metadata.
            </p>
            <ol>
              <li>
                <strong>Connect.</strong> Verify your identity and review the
                repositories visible to your GitHub App.
              </li>
              <li>
                <strong>Map.</strong> Inspect files, symbols and imports at an
                exact commit. Repository code is never run.
              </li>
              <li>
                <strong>Verify.</strong> Future answers will link claims to the
                exact source lines used as evidence.
              </li>
            </ol>
          </>
        )}
      </dialog>
    </div>
  );
}
