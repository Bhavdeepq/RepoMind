import Link from "next/link";
import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { LockKeyhole, BookOpen } from "lucide-react";
import {
  read,
  type Installation,
  type Page,
  type Repository,
  type User,
} from "@/lib/api";

export function Access({ user, local }: { user: User; local?: boolean }) {
  const [page, setPage] = useState(1);
  const [selection, select] = useState<number>();
  const [repoPage, setRepoPage] = useState(1);
  const installs = useQuery({
    queryKey: ["installs", user.login, page],
    queryFn: () =>
      read<Page<Installation>>("/github/installations?page=" + page),
  });
  const id = selection ?? installs.data?.items[0]?.id;
  const repos = useQuery({
    queryKey: ["repos", user.login, id, repoPage],
    enabled: !!id,
    queryFn: () =>
      read<Page<Repository>>(
        `/github/installations/${id}/repos?page=${repoPage}`,
      ),
  });
  return (
    <main className="wrap dashboard">
      <p className="eyebrow">Personal workspace</p>
      <h1>{user.workspace.name}</h1>
      {local && (
        <Link className="primary" href="/workspace">
          Open workspace index
        </Link>
      )}
      <p>
        Review repository access granted to the GitHub App. No source files are
        imported here.
      </p>
      {installs.isError || (id && repos.isError) ? (
        <p role="alert">
          Unable to verify access. Check your GitHub App permissions or sign in
          again.
        </p>
      ) : installs.isPending ? (
        <p>Checking access…</p>
      ) : !id ? (
        <p>
          No readable installations on this page. Grant the app read access to
          selected repositories in GitHub.
        </p>
      ) : (
        <>
          <label>
            Installation{" "}
            <select
              value={id}
              onChange={(e) => {
                select(Number(e.target.value));
                setRepoPage(1);
              }}
            >
              {installs.data.items.map((i) => (
                <option key={i.id} value={i.id}>
                  {i.account}
                </option>
              ))}
            </select>
          </label>
          {repos.isPending ? (
            <p>Checking repositories…</p>
          ) : (
            <>
              {!repos.data?.items.length && (
                <p>No readable repositories on this page.</p>
              )}
              <ul>
                {repos.data?.items.map((r) => (
                  <li key={r.id}>
                    {r.private ? (
                      <LockKeyhole size={16} />
                    ) : (
                      <BookOpen size={16} />
                    )}
                    {r.name} · {r.private ? "Private" : "Public"}
                  </li>
                ))}
              </ul>
              {repoPage > 1 && (
                <button onClick={() => setRepoPage(repoPage - 1)}>
                  Previous repositories
                </button>
              )}
              {repos.data?.nextPage && (
                <button onClick={() => setRepoPage(repoPage + 1)}>
                  Next repositories
                </button>
              )}
            </>
          )}
        </>
      )}
      {page > 1 && (
        <button
          onClick={() => {
            select(undefined);
            setRepoPage(1);
            setPage(page - 1);
          }}
        >
          Previous installations
        </button>
      )}
      {installs.data?.nextPage && (
        <button
          onClick={() => {
            select(undefined);
            setRepoPage(1);
            setPage(page + 1);
          }}
        >
          Next installations
        </button>
      )}
    </main>
  );
}
