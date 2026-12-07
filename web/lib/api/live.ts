import type { Api } from "./client";
import { readEvents } from "./sse";

export class ApiError extends Error {
  readonly requestId: string | null;
  readonly status: number;

  constructor(message: string, requestId: string | null = null, status = 0) {
    super(message);
    this.name = "ApiError";
    this.requestId = requestId;
    this.status = status;
  }
}

const unreachable =
  "Can't reach the CodeAtlas API. Check that the backend is running.";

async function toError(response: Response): Promise<ApiError> {
  const body = (await response.json().catch(() => null)) as {
    message?: string;
    requestId?: string;
  } | null;
  return new ApiError(
    body?.message ?? `Request failed with status ${response.status}.`,
    body?.requestId ?? response.headers.get("X-Request-ID"),
    response.status,
  );
}

async function send(path: string, init?: RequestInit): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      ...init,
      headers: { "Content-Type": "application/json", ...init?.headers },
    });
  } catch (error) {
    if (init?.signal?.aborted) throw error;
    throw new ApiError(unreachable);
  }
  if (!response.ok) throw await toError(response);
  return response;
}

async function json<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await send(path, init);
  return (await response.json()) as T;
}

const repoPath = (id: string) => `/repos/${encodeURIComponent(id)}`;

export const liveApi: Api = {
  mode: "live",
  createRepo: (url) =>
    json("/repos", { method: "POST", body: JSON.stringify({ url }) }),
  getRepo: (id) => json(repoPath(id)),
  getJob: (id) => json(`/jobs/${encodeURIComponent(id)}`),
  getTree: (id) => json(`${repoPath(id)}/tree`),
  getEndpoints: (id) => json(`${repoPath(id)}/endpoints`),
  getDependencies: (id) => json(`${repoPath(id)}/dependencies`),
  getFile: (id, path, start, end) => {
    const query = new URLSearchParams({ path });
    if (start) query.set("start", String(start));
    if (end) query.set("end", String(end));
    return json(`${repoPath(id)}/file?${query}`);
  },
  async *ask(request, signal) {
    const response = await send("/ask", {
      method: "POST",
      headers: { Accept: "text/event-stream" },
      body: JSON.stringify(request),
      signal,
    });
    if (!response.body) throw new ApiError(unreachable);
    yield* readEvents(response.body);
  },
  feedback: async (traceId, score, comment) => {
    await send("/feedback", {
      method: "POST",
      body: JSON.stringify({ traceId, score, comment }),
    });
  },
};
