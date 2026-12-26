import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Providers } from "@/app/providers";
import { Explorer } from "@/features/explorer/explorer";

const sha = "a".repeat(40);
const job = {
  id: "ready",
  repository: "demo/repo",
  state: "ready",
  sha,
  reused: 0,
  summary: { files: 1, symbols: 1, chunks: 2, skipped: {}, partial: 0 },
};
const file = {
  id: "f",
  path: "src/hello world.py",
  language: "Python",
  symbols: 1,
};

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

function mount(runs: object[]) {
  const request = vi.fn(async (url: string, options: RequestInit) => {
    if (options.method === "POST") return Response.json({ id: "new" });
    if (url.endsWith("/files")) return Response.json([file]);
    if (url.endsWith("/files/f"))
      return Response.json({
        ...file,
        sha,
        source: "import os\n\ndef hello(): pass",
        analysis: {
          status: "parsed",
          symbols: [{ name: "hello", kind: "function", start: 3, end: 3 }],
          imports: [{ text: "import os", line: 1 }],
        },
      });
    return Response.json(runs);
  });
  vi.stubGlobal("fetch", request);
  render(
    <Providers>
      <Explorer />
    </Providers>,
  );
  return request;
}

test("filters paths and jumps to a symbol and an import at the pinned revision", async () => {
  mount([job]);
  fireEvent.click(await screen.findByTitle("function · hello"));
  expect(screen.getByRole("link", { name: "L3" }).getAttribute("href")).toBe(
    `https://github.com/demo/repo/blob/${sha}/src/hello%20world.py#L3`,
  );
  fireEvent.click(screen.getByTitle("import os"));
  expect(screen.getByRole("link", { name: "L1" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Search files"), {
    target: { value: "missing" },
  });
  expect(screen.getByText("No matching files")).toBeTruthy();
});

test("a failed refresh leaves the old revision readable and retry sends a new request key", async () => {
  const request = mount([
    {
      ...job,
      id: "failed",
      state: "failed",
      requested_sha: sha,
      error: "Interrupted",
    },
    job,
  ]);
  await screen.findByTitle("function · hello");
  fireEvent.click(screen.getByRole("button", { name: "Retry" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      "/api/v1/public/indexes",
      expect.objectContaining({
        method: "POST",
        body: JSON.stringify({ repository: job.repository, commit: sha }),
        headers: expect.objectContaining({
          "X-RepoMind-Local": "1",
          "Idempotency-Key": expect.stringMatching(/^[a-f0-9-]{36}$/),
        }),
      }),
    ),
  );
});

test("cancel targets the running job only", async () => {
  const request = mount([{ ...job, id: "running", state: "fetching" }, job]);
  fireEvent.click(await screen.findByRole("button", { name: "Cancel" }));
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      "/api/v1/public/indexes/running/cancel",
      expect.objectContaining({ method: "POST" }),
    ),
  );
});
