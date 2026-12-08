export type RepoStatus = "indexing" | "indexed" | "stale" | "failed";
export interface Repo {
  id: string;
  url: string;
  fullName: string;
  commitSha: string;
  status: RepoStatus;
  fileCount: number;
}

export type IngestStepName =
  "clone" | "filter_redact" | "chunk_extract" | "embed" | "ready";
export interface IngestStep {
  name: IngestStepName;
  state: "pending" | "running" | "done" | "failed";
  detail?: string;
  durationMs?: number;
  progress?: number;
}
export interface IngestJob {
  id: string;
  repoId: string;
  steps: IngestStep[];
  error?: string;
}

export interface TreeNode {
  path: string;
  name: string;
  kind: "dir" | "file";
  children?: TreeNode[];
}
export interface Endpoint {
  method: string;
  path: string;
  handler: string;
  file: string;
  line: number;
}
export interface Dependency {
  ecosystem: string;
  name: string;
  version?: string;
  file: string;
}

export interface AskRequest {
  repoId: string;
  question: string;
  history: { role: "user" | "assistant"; content: string }[];
  sessionId: string;
}
export interface SourceRef {
  id: string;
  path: string;
  startLine: number;
  endLine: number;
}
export interface Citation extends SourceRef {
  sha: string;
  verified: boolean;
  trimmed: boolean;
  claim?: string;
}

export type AskEvent =
  | { type: "sources"; sources: SourceRef[] }
  | { type: "token"; text: string }
  | { type: "citations"; citations: Citation[] }
  | {
      type: "refused";
      reason: "out_of_scope" | "unsafe" | "not_found";
      message: string;
      nearest?: SourceRef[];
    }
  | { type: "error"; message: string; requestId: string }
  | {
      type: "done";
      traceId: string | null;
      tokensIn: number;
      tokensOut: number;
      costUsd: number;
      latencyMs: number;
    };
