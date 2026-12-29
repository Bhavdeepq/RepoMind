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

function mount(
  runs: object[],
  personal?: { login: string; csrfToken: string },
  graphFixture = false,
) {
  const request = vi.fn(async (url: string, options: RequestInit) => {
    if (url.endsWith("/history")) return Response.json([]);
    if (url.endsWith("/graph"))
      return Response.json({
        nodes: [file, { id: "g", path: "src/helper.py" }],
        edges: [{ source: file.path, target: "src/helper.py" }],
        unresolved: 2,
        resolved: 1,
        standard: 4,
        external: 3,
        missing: [{ path: file.path, line: 1 }],
      });
    if (url.endsWith("/ask"))
      return new Response(
        "event: progress\ndata: {}\n\nevent: answer\ndata: " +
          JSON.stringify({
            draft: "Matched source",
            route: "symbol lookup",
            inferenceMs: 10,
            results: [
              {
                file: "f",
                path: file.path,
                start: 3,
                end: 3,
                evidenceId: "cite",
                snippet: "def hello(): pass",
                url: "https://github.com/demo/repo",
              },
            ],
          }) +
          "\n\n",
      );
    if (options.method === "POST") return Response.json({ id: "new" });
    if (url.endsWith("/files"))
      return Response.json(
        graphFixture
          ? [file, { ...file, id: "g", path: "src/helper.py" }]
          : [file],
      );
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
      <Explorer personal={personal} />
    </Providers>,
  );
  return request;
}

test("graph displays connected files and lets the user navigate", async () => {
  mount([job], undefined, true);
  const button = await screen.findByRole("button", {
    name: "Repository graph",
  });
  const dialog = document.querySelector(
    'dialog[aria-labelledby="graph-title"]',
  ) as HTMLDialogElement;
  dialog.showModal = () => dialog.setAttribute("open", "");
  fireEvent.click(button);
  expect(await screen.findByLabelText("Select src/helper.py")).toBeTruthy();
  expect(screen.getByText(/2 unresolved import statements/)).toBeTruthy();
  fireEvent.click(screen.getByText(/2 unresolved import statements/));
  expect(screen.getByText(/hello world.py · L1/)).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Zoom in" }));
  expect(screen.getByText("125%")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Folders (1)" }));
  expect(screen.queryByLabelText("Select src/helper.py")).toBeNull();
  fireEvent.click(screen.getByLabelText("Select src"));
  expect(screen.getByLabelText("Select src/helper.py")).toBeTruthy();
  fireEvent.click(screen.getByLabelText("Select src/helper.py"));
  expect((screen.getByLabelText("Graph file") as HTMLSelectElement).value).toBe(
    "src/helper.py",
  );
});

test("workspace deletion needs explicit confirmation and a scoped CSRF token", async () => {
  const request = mount([job], { login: "user", csrfToken: "csrf" });
  const confirm = vi
    .spyOn(window, "confirm")
    .mockReturnValueOnce(false)
    .mockReturnValueOnce(true);
  const remove = await screen.findByRole("button", {
    name: "Delete local revision",
  });
  fireEvent.click(remove);
  expect(request.mock.calls.some(([, opts]) => opts.method === "DELETE")).toBe(
    false,
  );
  fireEvent.click(remove);
  expect(confirm).toHaveBeenCalledTimes(2);
  await waitFor(() =>
    expect(request).toHaveBeenCalledWith(
      "/api/v1/workspace/indexes/ready",
      expect.objectContaining({
        method: "DELETE",
        headers: expect.objectContaining({ "X-CSRF-Token": "csrf" }),
      }),
    ),
  );
});

test("local answer links to a pinned file line", async () => {
  mount([job]);
  await screen.findByTitle("function · hello");
  const modal = document.querySelector<HTMLDialogElement>(
    'dialog[aria-labelledby="search-title"]',
  )!;
  modal.setAttribute("open", "");
  modal.close = () => modal.removeAttribute("open");
  fireEvent.change(screen.getByLabelText("Task"), {
    target: { value: "explain" },
  });
  fireEvent.change(screen.getByLabelText("Search code"), {
    target: { value: "where is hello?" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  expect(await screen.findByText("Matched source")).toBeTruthy();
  fireEvent.click(screen.getByText(/\[1\] src/));
  expect(screen.getByRole("link", { name: "L3" })).toBeTruthy();
});

test("opt-in answers resume only in the selected revision and can be cleared", async () => {
  sessionStorage.clear();
  mount([job]);
  await screen.findByTitle("function · hello");
  document
    .querySelector('dialog[aria-labelledby="search-title"]')!
    .setAttribute("open", "");
  fireEvent.click(screen.getByLabelText(/Save answers in local database/));
  fireEvent.change(screen.getByLabelText("Task"), {
    target: { value: "auto" },
  });
  fireEvent.change(screen.getByLabelText("Search code"), {
    target: { value: "where is hello?" },
  });
  fireEvent.click(screen.getByRole("button", { name: "Ask" }));
  await screen.findByText("Matched source");
  cleanup();
  mount([{ ...job, id: "other" }]);
  await screen.findByTitle("function · hello");
  expect(screen.queryByLabelText("Resume question")).toBeNull();
  cleanup();
  mount([job]);
  await screen.findByTitle("function · hello");
  document
    .querySelector('dialog[aria-labelledby="search-title"]')!
    .setAttribute("open", "");
  fireEvent.change(screen.getByLabelText("Resume question"), {
    target: { value: "0" },
  });
  expect(screen.getByText("Matched source")).toBeTruthy();
  fireEvent.click(screen.getByLabelText(/Save answers in local database/));
  expect(sessionStorage.length).toBe(0);
});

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
