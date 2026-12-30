"use client";
import Link from "next/link";
import { useQuery } from "@tanstack/react-query";
import { currentUser } from "@/lib/api";
import { useTheme } from "@/lib/theme";
import { Explorer } from "@/features/explorer/explorer";
import { KeycapAnchor } from "@/components/ui/swiss-controls";
import "../explore/explore.css";

export default function WorkspacePage() {
  const { dark } = useTheme();
  const session = useQuery({
    queryKey: ["me"],
    queryFn: currentUser,
    refetchInterval: 15000,
    staleTime: 0,
  });
  if (session.isPending)
    return (
      <div className={dark ? "surface dark" : "surface"}>
        <main className="wrap dashboard">
          <p>Checking your session…</p>
        </main>
      </div>
    );
  if (session.isError || !session.data)
    return (
      <div className={dark ? "surface dark" : "surface"}>
        <main className="wrap dashboard">
          <p className="eyebrow">Personal workspace</p>
          <h1>Sign in to open your workspace.</h1>
          <div className="actions">
            <KeycapAnchor href="/api/v1/auth/google/start?destination=/workspace">
              Sign in with Google
            </KeycapAnchor>
            <Link className="outline" href="/">
              Return home
            </Link>
          </div>
        </main>
      </div>
    );
  return <Explorer key={session.data.login} personal={session.data} />;
}
