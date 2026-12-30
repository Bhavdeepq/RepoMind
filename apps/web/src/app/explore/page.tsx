"use client";

import { useQuery } from "@tanstack/react-query";
import { currentUser, read, type Health } from "@/lib/api";
import { Explorer } from "@/features/explorer/explorer";
import { KeycapAnchor } from "@/components/ui/swiss-controls";
import "./explore.css";

export default function Page() {
  const user = useQuery({
    queryKey: ["me"],
    queryFn: currentUser,
  });
  const health = useQuery({
    queryKey: ["health"],
    queryFn: () => read<Health>("/health/live"),
  });

  if (user.isPending || health.isPending) {
    return (
      <div className="surface dark">
        <main className="wrap dashboard">
          <p>Loading workspace…</p>
        </main>
      </div>
    );
  }

  if (user.data) {
    return <Explorer key={user.data.login} personal={user.data} />;
  }

  if (health.data?.googleConfigured) {
    return (
      <div className="surface dark">
        <main className="wrap dashboard">
          <p className="eyebrow">Personal workspace</p>
          <h1>Sign in to explore repositories.</h1>
          <p>
            Sign in with Google to get your own workspace where you can import,
            explore, and delete your repositories.
          </p>
          <KeycapAnchor href="/api/v1/auth/google/start?destination=/workspace">
            Sign in with Google
          </KeycapAnchor>
        </main>
      </div>
    );
  }

  return <Explorer />;
}
