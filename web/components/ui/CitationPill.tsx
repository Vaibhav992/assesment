import type { SourceRef } from "@/lib/api/contract";
import { AlertIcon, CheckIcon, FileIcon, PendingIcon } from "./icons";

export type CitationState =
  "verified" | "trimmed" | "unverified" | "streaming" | "source" | "nearest";

const looks: Record<
  CitationState,
  { idle: string; icon: string; status: string }
> = {
  verified: {
    idle: "border-line2 bg-raised text-fg2 hover:border-acc hover:text-fg",
    icon: "text-ok",
    status: "verified",
  },
  trimmed: {
    idle: "border-dashed border-warn bg-raised text-fg2 hover:text-fg",
    icon: "text-warn",
    status: "verified, range trimmed",
  },
  unverified: {
    idle: "border-dashed border-err bg-raised text-fg2 hover:text-fg",
    icon: "text-err",
    status: "not verified",
  },
  streaming: {
    idle: "border-dashed border-line2 bg-transparent text-fg3 hover:text-fg2",
    icon: "text-fg3",
    status: "checking",
  },
  source: {
    idle: "border-line2 bg-transparent text-fg2 hover:border-acc hover:text-fg",
    icon: "text-fg3",
    status: "retrieved source",
  },
  nearest: {
    idle: "border-line2 bg-transparent text-fg2 hover:border-acc hover:text-fg",
    icon: "text-fg3",
    status: "closest match",
  },
};

const glyphs = {
  verified: CheckIcon,
  trimmed: CheckIcon,
  unverified: AlertIcon,
  streaming: PendingIcon,
  source: FileIcon,
  nearest: FileIcon,
};

export function rangeLabel(source: Pick<SourceRef, "startLine" | "endLine">) {
  return source.startLine === source.endLine
    ? `${source.startLine}`
    : `${source.startLine}–${source.endLine}`;
}

export function CitationPill({
  source,
  state = "verified",
  selected = false,
  onSelect,
}: {
  source: SourceRef;
  state?: CitationState;
  selected?: boolean;
  onSelect?: () => void;
}) {
  const file = source.path.split("/").pop() ?? source.path;
  const range = rangeLabel(source);
  const look = looks[state];
  const solid =
    state === "verified" || state === "source" || state === "nearest";
  const tone = selected
    ? `${solid ? "" : "border-dashed "}border-acc bg-acctint text-fg`
    : look.idle;
  const Glyph = glyphs[state];

  return (
    <button
      type="button"
      aria-pressed={selected}
      aria-label={`${file}:${range}, ${state === "source" || state === "nearest" ? "" : "citation "}${look.status}`}
      title={source.path}
      onClick={onSelect}
      className={`mr-0.5 ml-1 inline-flex h-5 max-w-full cursor-pointer items-center gap-1 rounded border px-1.5 align-[1px] font-mono text-meta leading-none font-medium whitespace-nowrap transition-colors duration-150 ease-out ${tone}`}
    >
      <Glyph className={look.icon} />
      <span className="truncate">
        {file}:{range}
      </span>
    </button>
  );
}
