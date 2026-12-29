"use client";

import { useState } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { CommandPalette } from "@/components/ui/command-palette";

export function Providers({ children }: { children: React.ReactNode }) {
  const [client] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: { retry: false, staleTime: 10_000, gcTime: 0 },
        },
      }),
  );
  return (
    <QueryClientProvider client={client}>
      {children}
      <CommandPalette />
    </QueryClientProvider>
  );
}
