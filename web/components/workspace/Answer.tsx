"use client";

import {
  createContext,
  useContext,
  type ComponentProps,
  type ReactNode,
} from "react";
import Markdown, { type Components, type ExtraProps } from "react-markdown";
import { citationIdFrom, remarkCitations } from "@/lib/citations";
import type { SourceRef } from "@/lib/api/contract";
import { Button } from "@/components/ui/Button";
import {
  CitationPill,
  rangeLabel,
  type CitationState,
} from "@/components/ui/CitationPill";
import { CopyButton } from "@/components/ui/CopyButton";
import { IconButton } from "@/components/ui/IconButton";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  CheckCircleIcon,
  ChevronRightIcon,
  CircleIcon,
  ErrorIcon,
  RetryIcon,
  ThumbIcon,
  WarnIcon,
} from "@/components/ui/icons";
import { TokenLine, useTokens } from "./Code";
import { citationTarget, sourceTarget, type Target, type Turn } from "./types";

interface CiteContextValue {
  turn: Turn;
  selectedKey: string | null;
  onSelect: (target: Target, group: Target[]) => void;
}

const CiteContext = createContext<CiteContextValue | null>(null);

const plural = (count: number, word: string) =>
  `${count.toLocaleString("en-US")} ${word}${count === 1 ? "" : "s"}`;

function resolve(turn: Turn, id: string) {
  const citation = turn.citations?.find((item) => item.id === id);
  if (citation) {
    const target = citationTarget(turn, citation);
    return { source: citation as SourceRef, target, state: target.state! };
  }
  const source = turn.sources?.find((item) => item.id === id);
  if (!source) return null;
  const state: CitationState =
    turn.status === "streaming" && !turn.citations ? "streaming" : "unverified";
  return { source, target: sourceTarget(turn, source, state), state };
}

function citationGroup(turn: Turn): Target[] {
  return (turn.citations ?? []).map((citation) =>
    citationTarget(turn, citation),
  );
}

function CiteLink({ href, children }: ComponentProps<"a"> & ExtraProps) {
  const context = useContext(CiteContext);
  const id = citationIdFrom(href);
  if (id && context) {
    const hit = resolve(context.turn, id);
    if (!hit) return <>{`[${id}]`}</>;
    const group = citationGroup(context.turn);
    return (
      <CitationPill
        source={hit.source}
        state={hit.state}
        selected={context.selectedKey === hit.target.key}
        onSelect={() =>
          context.onSelect(hit.target, group.length ? group : [hit.target])
        }
      />
    );
  }
  if (href && /^https?:\/\//i.test(href)) {
    return (
      <a
        href={href}
        target="_blank"
        rel="noopener noreferrer nofollow"
        className="text-acc underline decoration-accline underline-offset-2 hover:decoration-acc"
      >
        {children}
      </a>
    );
  }
  return <>{children}</>;
}

type HastNode = NonNullable<ExtraProps["node"]>["children"][number];

function textOf(node: HastNode): string {
  if (node.type === "text") return node.value;
  if ("children" in node) return node.children.map(textOf).join("");
  return "";
}

function CodeBlock({ node }: ComponentProps<"pre"> & ExtraProps) {
  const context = useContext(CiteContext);
  const code = node?.children.find(
    (child) => child.type === "element" && child.tagName === "code",
  );
  const classes =
    code && code.type === "element" ? code.properties.className : undefined;
  const language = (Array.isArray(classes) ? classes : [])
    .map(String)
    .find((name) => name.startsWith("language-"))
    ?.slice(9);
  const text = code ? textOf(code).replace(/\n$/, "") : "";
  const streaming = context?.turn.status === "streaming";
  const tokens = useTokens(
    text,
    language ? `x.${language}` : undefined,
    !streaming,
  );
  const lines = text.split("\n");

  return (
    <div className="my-4 overflow-hidden rounded-md border border-line bg-pane">
      <div className="flex h-8 items-center justify-between border-b border-line pr-0.5 pl-3">
        <span className="font-mono text-meta text-fg3">
          {language ?? "code"}
        </span>
        <CopyButton text={text} label="Copy code" />
      </div>
      <pre className="overflow-x-auto px-3 py-2.5 font-mono text-code text-fg">
        <code>
          {lines.map((line, index) => (
            <span key={index} className="block min-h-5">
              <TokenLine tokens={tokens?.[index]} fallback={line} />
            </span>
          ))}
        </code>
      </pre>
    </div>
  );
}

function InlineCode({ children }: ComponentProps<"code"> & ExtraProps) {
  return (
    <code className="rounded bg-raised px-1 py-px font-mono text-[0.86em] text-fg">
      {children}
    </code>
  );
}

const components: Components = {
  a: CiteLink,
  pre: CodeBlock,
  code: InlineCode,
  img: () => null,
  p: ({ children }) => <p className="my-3 first:mt-0 last:mb-0">{children}</p>,
  ul: ({ children }) => (
    <ul className="my-3 list-disc space-y-1 pl-5 marker:text-fg3">
      {children}
    </ul>
  ),
  ol: ({ children }) => (
    <ol className="my-3 list-decimal space-y-1 pl-5 marker:text-fg3">
      {children}
    </ol>
  ),
  li: ({ children }) => <li className="pl-1">{children}</li>,
  strong: ({ children }) => (
    <strong className="font-semibold text-fg">{children}</strong>
  ),
  h1: ({ children }) => (
    <h3 className="mt-5 mb-2 text-ui font-semibold">{children}</h3>
  ),
  h2: ({ children }) => (
    <h3 className="mt-5 mb-2 text-ui font-semibold">{children}</h3>
  ),
  h3: ({ children }) => (
    <h4 className="mt-5 mb-2 text-ui font-semibold">{children}</h4>
  ),
  h4: ({ children }) => (
    <h4 className="mt-4 mb-2 text-ui font-semibold">{children}</h4>
  ),
  blockquote: ({ children }) => (
    <blockquote className="my-3 pl-4 text-fg2">{children}</blockquote>
  ),
  hr: () => <hr className="my-5 border-line" />,
  table: ({ children }) => (
    <div className="my-3 overflow-x-auto">
      <table className="w-full border-collapse text-ui">{children}</table>
    </div>
  ),
  th: ({ children }) => (
    <th className="border border-line px-2 py-1 text-left font-medium">
      {children}
    </th>
  ),
  td: ({ children }) => (
    <td className="border border-line px-2 py-1">{children}</td>
  ),
};

const plugins = [remarkCitations];

function Prose({ text }: { text: string }) {
  return (
    <div className="text-prose text-fg">
      <Markdown remarkPlugins={plugins} components={components} skipHtml>
        {text}
      </Markdown>
    </div>
  );
}

function Thinking({ turn }: { turn: Turn }) {
  return (
    <div aria-hidden="true" className="space-y-[11px] pt-1">
      <Skeleton className="h-3 w-full" />
      <div className="flex items-center gap-2">
        <Skeleton className="h-3 flex-1" />
        <Skeleton className="h-5 w-32" />
      </div>
      <Skeleton className="h-3 w-11/12" />
      <div className="flex items-center gap-2">
        <Skeleton className="h-3 w-3/5" />
        {turn.sources && turn.sources.length > 1 && (
          <Skeleton className="h-5 w-28" />
        )}
      </div>
    </div>
  );
}

function Notice({
  icon,
  title,
  children,
  role,
}: {
  icon: ReactNode;
  title: string;
  children: ReactNode;
  role?: "alert" | "note";
}) {
  return (
    <div
      role={role}
      className="flex gap-3 rounded-md border border-line bg-pane p-4"
    >
      <span className="mt-0.5">{icon}</span>
      <div className="min-w-0 flex-1">
        <p className="text-ui font-medium text-fg">{title}</p>
        <div className="mt-1 text-prose text-fg2">{children}</div>
      </div>
    </div>
  );
}

function Refused({ turn }: { turn: Turn }) {
  const context = useContext(CiteContext);
  const refusal = turn.refusal!;
  if (refusal.reason === "not_found") {
    const nearest = refusal.nearest ?? [];
    const group = nearest.map((source) =>
      sourceTarget(turn, source, "nearest"),
    );
    return (
      <Notice
        role="note"
        icon={<WarnIcon className="text-warn" />}
        title="No confident answer"
      >
        <p>{refusal.message}</p>
        {nearest.length > 0 && (
          <div className="-ml-1 mt-3 flex flex-wrap gap-y-1.5">
            {nearest.map((source, index) => (
              <CitationPill
                key={source.id}
                source={source}
                state="nearest"
                selected={context?.selectedKey === group[index].key}
                onSelect={() => context?.onSelect(group[index], group)}
              />
            ))}
          </div>
        )}
      </Notice>
    );
  }
  if (refusal.reason === "unsafe") {
    return (
      <Notice
        role="note"
        icon={<ErrorIcon className="text-err" />}
        title="Request refused"
      >
        <p>{refusal.message}</p>
      </Notice>
    );
  }
  return (
    <Notice
      role="note"
      icon={<CircleIcon className="text-fg3" />}
      title="Outside this repository"
    >
      <p>{refusal.message}</p>
    </Notice>
  );
}

function Failed({ turn, onRetry }: { turn: Turn; onRetry: () => void }) {
  const error = turn.error!;
  return (
    <Notice
      role="alert"
      icon={<ErrorIcon className="text-err" />}
      title="The answer failed"
    >
      <p>{error.message}</p>
      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button onClick={onRetry}>
          <RetryIcon />
          Retry
        </Button>
        {error.requestId && (
          <span className="inline-flex items-center gap-1 font-mono text-meta text-fg3">
            Request ID {error.requestId}
            <CopyButton text={error.requestId} label="Copy request ID" />
          </span>
        )}
      </div>
    </Notice>
  );
}

function Verification({ turn }: { turn: Turn }) {
  const citations = turn.citations ?? [];
  const verified = citations.filter((item) => item.verified).length;
  const trimmed = citations.filter(
    (item) => item.verified && item.trimmed,
  ).length;
  const all = citations.length > 0 && verified === citations.length;
  return (
    <p className="inline-flex items-center gap-1.5 text-control text-fg2">
      {all ? (
        <CheckCircleIcon className="text-ok" />
      ) : (
        <WarnIcon className="text-warn" />
      )}
      {citations.length === 0
        ? "No citations returned, so nothing here is verified"
        : `${verified} of ${plural(citations.length, "citation")} verified`}
      {trimmed > 0 && (
        <span className="text-fg3">
          · {trimmed} {trimmed === 1 ? "range" : "ranges"} trimmed
        </span>
      )}
    </p>
  );
}

function Sources({ turn }: { turn: Turn }) {
  const context = useContext(CiteContext);
  const sources = turn.sources ?? [];
  if (sources.length === 0) return null;
  const items = sources.map((source) => {
    const citation = turn.citations?.find((item) => item.id === source.id);
    return citation
      ? citationTarget(turn, citation)
      : sourceTarget(turn, source, "source");
  });
  return (
    <details className="group mt-3">
      <summary className="inline-flex h-6 cursor-pointer list-none items-center gap-1 rounded text-control text-fg3 transition-colors duration-150 ease-out hover:text-fg2 [&::-webkit-details-marker]:hidden">
        <ChevronRightIcon className="transition-transform duration-150 ease-out group-open:rotate-90" />
        {plural(sources.length, "source")} retrieved
      </summary>
      <ul className="mt-2 space-y-1">
        {sources.map((source, index) => (
          <li key={source.id} className="flex min-w-0 items-center gap-2">
            <span className="w-6 shrink-0 font-mono text-meta text-fg3">
              {source.id}
            </span>
            <CitationPill
              source={source}
              state={items[index].state}
              selected={context?.selectedKey === items[index].key}
              onSelect={() => context?.onSelect(items[index], items)}
            />
            <span
              className="min-w-0 truncate font-mono text-meta text-fg3"
              title={source.path}
            >
              {source.path}
            </span>
          </li>
        ))}
      </ul>
    </details>
  );
}

function plainText(turn: Turn) {
  return turn.text.replace(/\[(S\d+)\]/g, (marker, id: string) => {
    const hit = resolve(turn, id);
    if (!hit) return marker;
    return `[${hit.source.path}:${rangeLabel(hit.source)}]`;
  });
}

function Feedback({
  turn,
  onRate,
}: {
  turn: Turn;
  onRate: (score: 1 | -1) => void;
}) {
  const traceId = turn.usage?.traceId;
  if (!traceId) return null;
  return (
    <div className="flex items-center gap-0.5">
      <IconButton
        label="Helpful answer"
        aria-pressed={turn.feedback === 1}
        disabled={turn.feedback !== undefined}
        onClick={() => onRate(1)}
        className={turn.feedback === 1 ? "text-acc disabled:opacity-100" : ""}
      >
        <ThumbIcon />
      </IconButton>
      <IconButton
        label="Not helpful"
        aria-pressed={turn.feedback === -1}
        disabled={turn.feedback !== undefined}
        onClick={() => onRate(-1)}
        className={turn.feedback === -1 ? "text-acc disabled:opacity-100" : ""}
      >
        <ThumbIcon className="rotate-180" />
      </IconButton>
      <span className="ml-1 text-meta text-fg3" aria-live="polite">
        {turn.feedbackFailed
          ? "Couldn't send feedback"
          : turn.feedback
            ? "Thanks, feedback saved"
            : ""}
      </span>
    </div>
  );
}

function metaLine(turn: Turn) {
  const sources = turn.sources?.length ?? 0;
  if (turn.status === "streaming") {
    if (turn.sources === null) return "Searching the index…";
    return turn.text
      ? `Writing from ${plural(sources, "source")}…`
      : `Reading ${plural(sources, "source")}…`;
  }
  const parts = [
    new Date(turn.askedAt).toLocaleTimeString([], {
      hour: "2-digit",
      minute: "2-digit",
    }),
  ];
  if (turn.sources) parts.push(plural(sources, "source"));
  if (turn.usage) {
    parts.push(
      `${(turn.usage.latencyMs / 1000).toFixed(1)} s`,
      plural(turn.usage.tokensIn + turn.usage.tokensOut, "token"),
      `$${turn.usage.costUsd.toFixed(4)}`,
    );
  }
  if (turn.status === "stopped") parts.push("stopped");
  return parts.join(" · ");
}

export function TurnView({
  turn,
  selectedKey,
  onSelect,
  onRetry,
  onRate,
}: {
  turn: Turn;
  selectedKey: string | null;
  onSelect: (target: Target, group: Target[]) => void;
  onRetry: (turn: Turn) => void;
  onRate: (turn: Turn, score: 1 | -1) => void;
}) {
  const streaming = turn.status === "streaming";
  const showFooter = turn.status === "done" && turn.text;

  return (
    <CiteContext.Provider value={{ turn, selectedKey, onSelect }}>
      <article
        aria-labelledby={`${turn.id}-question`}
        aria-busy={streaming}
        className="border-t border-line py-7 first:border-t-0"
      >
        <h2
          id={`${turn.id}-question`}
          className="text-question font-semibold break-words text-fg"
        >
          {turn.question}
        </h2>
        <p className="mt-1.5 font-mono text-meta text-fg3 tabular-nums">
          {metaLine(turn)}
        </p>

        <div className="mt-4">
          {turn.status === "refused" ? (
            <Refused turn={turn} />
          ) : turn.status === "error" ? (
            <>
              {turn.text && <Prose text={turn.text} />}
              <div className={turn.text ? "mt-4" : ""}>
                <Failed turn={turn} onRetry={() => onRetry(turn)} />
              </div>
            </>
          ) : turn.text ? (
            <Prose text={turn.text} />
          ) : streaming ? (
            <Thinking turn={turn} />
          ) : turn.status === "stopped" ? null : (
            <p className="text-prose text-fg3">
              The model returned an empty answer.
            </p>
          )}
        </div>

        {turn.status === "stopped" && (
          <p className="mt-4 flex items-center gap-2 text-control text-fg3">
            Stopped before the answer finished.
            <Button onClick={() => onRetry(turn)}>
              <RetryIcon />
              Ask again
            </Button>
          </p>
        )}

        {showFooter && (
          <div className="mt-5 border-t border-line pt-3">
            <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
              <Verification turn={turn} />
              <div className="flex items-center gap-1">
                <Feedback turn={turn} onRate={(score) => onRate(turn, score)} />
                <CopyButton text={plainText(turn)} label="Copy answer" />
              </div>
            </div>
            <Sources turn={turn} />
          </div>
        )}
        {turn.status === "stopped" &&
          turn.sources &&
          turn.sources.length > 0 && <Sources turn={turn} />}
      </article>
    </CiteContext.Provider>
  );
}
