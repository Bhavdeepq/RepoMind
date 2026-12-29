export type Action =
  | { repository: string; commit?: string | null }
  | { cancel: string }
  | { remove: string };
export const busy = (job: { state: string }) =>
  ["queued", "fetching", "parsing"].includes(job.state);

export async function change(input: Action, root: string, csrf?: string) {
  const cancel = "cancel" in input;
  const remove = "remove" in input;
  const response = await fetch(
    "/api/v1" +
      root +
      (cancel
        ? "/" + input.cancel + "/cancel"
        : remove
          ? "/" + input.remove
          : ""),
    {
      method: remove ? "DELETE" : "POST",
      headers: {
        "Content-Type": "application/json",
        "Idempotency-Key": crypto.randomUUID(),
        "X-RepoMind-Local": "1",
        ...(csrf ? { "X-CSRF-Token": csrf } : {}),
      },
      body: cancel || remove ? undefined : JSON.stringify(input),
    },
  );
  const result = await response.json();
  if (!response.ok)
    throw new Error(
      response.status === 422
        ? "Use owner/repository and an optional full 40-character commit SHA."
        : result.detail || "Request failed.",
    );
  return result.id as string;
}
