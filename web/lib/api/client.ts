import type {
  AskEvent,
  AskRequest,
  Dependency,
  Endpoint,
  IngestJob,
  Repo,
  TreeNode,
} from "./contract";
import { ApiError, liveApi } from "./live";
import { mockApi } from "./mock";

export interface FileSlice {
  path: string;
  startLine: number;
  lines: string[];
}

export interface Api {
  mode: "mock" | "live";
  createRepo(url: string): Promise<{ repo: Repo; job: IngestJob }>;
  getRepo(id: string): Promise<Repo>;
  getJob(id: string): Promise<IngestJob>;
  getTree(repoId: string): Promise<TreeNode>;
  getEndpoints(repoId: string): Promise<Endpoint[]>;
  getDependencies(repoId: string): Promise<Dependency[]>;
  getFile(
    repoId: string,
    path: string,
    start?: number,
    end?: number,
  ): Promise<FileSlice>;
  ask(request: AskRequest, signal: AbortSignal): AsyncIterable<AskEvent>;
  feedback(traceId: string, score: 1 | -1, comment?: string): Promise<void>;
}

export { ApiError };

export const api: Api =
  process.env.NEXT_PUBLIC_API_MODE === "live" ? liveApi : mockApi;
