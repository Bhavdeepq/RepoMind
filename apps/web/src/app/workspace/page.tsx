"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { currentUser } from "@/lib/api";
import { Explorer } from "@/features/explorer/explorer";
import "../explore/explore.css";

export default function WorkspacePage() {
  const session = useQuery({
    queryKey: ["me"],
    queryFn: currentUser,
    refetchInterval: 15000,
    staleTime: 0,
  });
  if (session.isPending)
    return <main className="wrap">Checking your session…</main>;
  if (session.isError || !session.data)
    return (
      <main className="wrap dashboard">
        <h1>Sign in to open your workspace.</h1>
        <Link className="primary" href="/">
          Return home
        </Link>
      </main>
    );
  return <Explorer key={session.data.login} personal={session.data} />;
}
