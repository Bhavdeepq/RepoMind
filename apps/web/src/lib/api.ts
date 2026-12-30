export type User = {
  login: string;
  workspace: { name: string };
  csrfToken: string;
};
export type Health = {
  status: string;
  githubConfigured: boolean;
  googleConfigured?: boolean;
  localPublicIndex?: boolean;
};
export type Installation = { id: number; account: string };
export type Repository = { id: number; name: string; private: boolean };
export type Page<T> = { items: T[]; nextPage: number | null };

export async function read<T>(path: string): Promise<T> {
  const response = await fetch("/api/v1" + path, { cache: "no-store" });
  if (!response.ok)
    throw new Error(
      response.status === 401 ? "Sign in again." : "Service unavailable.",
    );
  return response.json();
}

export async function currentUser(): Promise<User | null> {
  const response = await fetch("/api/v1/me", { cache: "no-store" });
  if (response.status === 401) return null;
  if (!response.ok) throw new Error("Could not check your session.");
  return response.json();
}

export async function signOut(csrf: string) {
  const response = await fetch("/api/v1/auth/logout", {
    method: "POST",
    headers: { "X-CSRF-Token": csrf },
  });
  if (!response.ok) throw new Error("Sign out failed. Refresh and retry.");
}
