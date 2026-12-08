import type { AskEvent, Citation, SourceRef } from "@/lib/api/contract";
import type { CitationState } from "@/components/ui/CitationPill";

export type Refusal = Extract<AskEvent, { type: "refused" }>;
export type Usage = Extract<AskEvent, { type: "done" }>;

export interface Turn {
  id: string;
  question: string;
  askedAt: number;
  status: "streaming" | "done" | "refused" | "error" | "stopped";
  sources: SourceRef[] | null;
  text: string;
  citations: Citation[] | null;
  refusal?: Refusal;
  error?: { message: string; requestId: string | null };
  usage?: Usage;
  feedback?: 1 | -1;
  feedbackFailed?: boolean;
}

export interface Target {
  key: string;
  path: string;
  range?: [number, number];
  claim?: string;
  sha?: string;
  label?: string;
  state?: CitationState;
  question?: string;
}

export interface Selection {
  target: Target;
  group: Target[];
}

export function citationState(
  citation: Pick<Citation, "verified" | "trimmed">,
): CitationState {
  if (!citation.verified) return "unverified";
  return citation.trimmed ? "trimmed" : "verified";
}

export function citationTarget(turn: Turn, citation: Citation): Target {
  return {
    key: `${turn.id}:${citation.id}`,
    path: citation.path,
    range: [citation.startLine, citation.endLine],
    claim: citation.claim,
    sha: citation.sha,
    label: citation.id,
    state: citationState(citation),
  };
}

export function sourceTarget(
  turn: Turn,
  source: SourceRef,
  state: CitationState,
): Target {
  return {
    key: `${turn.id}:${source.id}`,
    path: source.path,
    range: [source.startLine, source.endLine],
    label: source.id,
    state,
  };
}

export function fileTarget(path: string, line?: number): Target {
  return {
    key: `file:${path}:${line ?? ""}`,
    path,
    range: line ? [line, line] : undefined,
  };
}
