import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";
import { Providers } from "@/app/providers";
import { Home } from "@/components/home";

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

function mount(configured: boolean, dashboard = false) {
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string) => {
      if (url.endsWith("/me"))
        return dashboard
          ? Response.json({
              login: "jane",
              workspace: { name: "Personal" },
              csrfToken: "test",
            })
          : new Response(null, { status: 401 });
      if (url.includes("/repos?"))
        return Response.json({
          items: [{ id: 3, private: true, name: "jane/project" }],
        });
      if (url.includes("/installations?"))
        return Response.json({ items: [{ id: 2, account: "jane" }] });
      return Response.json({ status: "ok", githubConfigured: configured });
    }),
  );
  render(
    <Providers>
      <Home dashboard={dashboard} />
    </Providers>,
  );
}

test("unconfigured app offers setup and theme control", async () => {
  mount(false);
  expect(await screen.findByText("Setup required")).toBeTruthy();
  expect(screen.queryByText("Sign in")).toBeNull();
  fireEvent.click(screen.getByLabelText("Use light theme"));
  expect(screen.getByLabelText("Use dark theme")).toBeTruthy();
});

test("login points to same-origin backend", async () => {
  mount(true);
  expect(
    (await screen.findByText("Continue with GitHub")).getAttribute("href"),
  ).toBe("/api/v1/auth/github/start");
});

test("dashboard renders only authorized repository metadata", async () => {
  mount(true, true);
  expect(await screen.findByText(/jane\/project/)).toBeTruthy();
  expect(screen.getByText("Sign out")).toBeTruthy();
  expect(screen.queryByText("Import")).toBeNull();
});
