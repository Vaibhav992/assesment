"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type { FileSlice } from "@/lib/api/client";
import type { Repo } from "@/lib/api/contract";
import { Button, buttonClass } from "@/components/ui/Button";
import { rangeLabel } from "@/components/ui/CitationPill";
import { CopyButton } from "@/components/ui/CopyButton";
import { IconButton } from "@/components/ui/IconButton";
import { ModKbd } from "@/components/ui/Kbd";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  AlertIcon,
  CheckCircleIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  CloseIcon,
  ExternalIcon,
  WarnIcon,
} from "@/components/ui/icons";
import { TokenLine, useTokens } from "./Code";
import type { Target } from "./types";

const fileCache = new Map<string, Promise<FileSlice>>();

function loadFile(repoId: string, path: string) {
  const key = `${repoId}\u0000${path}`;
  let request = fileCache.get(key);
  if (!request) {
    request = api.getFile(repoId, path);
    request.catch(() => fileCache.delete(key));
    fileCache.set(key, request);
  }
  return request;
}

export function githubUrl(repo: Repo, target: Target) {
  const sha = target.sha ?? repo.commitSha;
  const anchor = target.range
    ? target.range[0] === target.range[1]
      ? `#L${target.range[0]}`
      : `#L${target.range[0]}-L${target.range[1]}`
    : "";
  const path = target.path.split("/").map(encodeURIComponent).join("/");
  return `https://github.com/${repo.fullName}/blob/${sha}/${path}${anchor}`;
}

const verdicts = {
  verified: {
    icon: <CheckCircleIcon className="text-ok" />,
    text: "Verified: the claim matches these lines at the indexed commit.",
  },
  trimmed: {
    icon: <WarnIcon className="text-warn" />,
    text: "Verified after trimming the cited range to the lines that match.",
  },
  unverified: {
    icon: <AlertIcon size={14} className="text-err" />,
    text: "Not verified: these lines could not be matched to the claim.",
  },
};

function useFile(repoId: string, path: string) {
  const key = `${repoId}\u0000${path}`;
  const [state, setState] = useState<{
    key: string;
    file?: FileSlice;
    error?: string;
  } | null>(null);

  useEffect(() => {
    let live = true;
    loadFile(repoId, path).then(
      (file) => live && setState({ key, file }),
      (error: unknown) =>
        live &&
        setState({
          key,
          error:
            error instanceof Error
              ? error.message
              : "The file could not be loaded.",
        }),
    );
    return () => {
      live = false;
    };
  }, [repoId, path, key]);

  return state?.key === key ? state : null;
}

function CodeView({
  repoId,
  target,
  onLoaded,
}: {
  repoId: string;
  target: Target;
  onLoaded: (key: string, snippet: string) => void;
}) {
  const state = useFile(repoId, target.path);
  const scroller = useRef<HTMLDivElement>(null);
  const file = state?.file;
  const code = file ? file.lines.join("\n") : "";
  const tokens = useTokens(code, target.path, Boolean(file));
  const [start, end] = target.range ?? [0, -1];
  const name = target.path.split("/").pop();

  useEffect(() => {
    if (!file) return;
    const lines = target.range
      ? file.lines.slice(start - file.startLine, end - file.startLine + 1)
      : file.lines;
    onLoaded(target.key, lines.join("\n"));
  }, [file, start, end, target.range, target.key, onLoaded]);

  useEffect(() => {
    const element = scroller.current;
    if (!element || !file) return;
    const line = element.querySelector<HTMLElement>(`[data-line="${start}"]`);
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    element.scrollTo({
      top: line ? Math.max(0, line.offsetTop - element.clientHeight * 0.25) : 0,
      behavior: reduce || !line ? "auto" : "smooth",
    });
  }, [file, start, target.key]);

  if (!state) {
    return (
      <div
        className="space-y-[9px] p-4"
        aria-busy="true"
        aria-label="Loading file"
      >
        {[64, 82, 40, 76, 58, 88, 34, 70].map((width, index) => (
          <Skeleton
            key={index}
            className="h-[11px]"
            style={{ width: `${width}%` }}
          />
        ))}
      </div>
    );
  }

  if (state.error || !file) {
    return (
      <div className="p-4" role="alert">
        <p className="text-ui font-medium text-fg">
          Couldn&apos;t load this file
        </p>
        <p className="mt-1 text-control text-fg2">{state.error}</p>
      </div>
    );
  }

  return (
    <div
      ref={scroller}
      tabIndex={0}
      role="region"
      aria-label={
        target.range
          ? `${name}, lines ${rangeLabel({ startLine: start, endLine: end })} highlighted`
          : `${name}`
      }
      className="relative min-h-0 flex-1 overflow-auto bg-pane font-mono text-code text-fg focus-visible:-outline-offset-2"
    >
      <pre className="min-w-max py-2">
        <code>
          {file.lines.map((line, index) => {
            const number = file.startLine + index;
            const hit = number >= start && number <= end;
            return (
              <span
                key={number}
                data-line={number}
                className={`flex transition-colors duration-200 ease-out ${hit ? "bg-hl" : ""}`}
              >
                <span
                  aria-hidden="true"
                  className={`w-11 shrink-0 pr-3 text-right tabular-nums select-none ${hit ? "text-acc" : "text-fg3"}`}
                >
                  {number}
                </span>
                <span className="pr-6">
                  <TokenLine tokens={tokens?.[index]} fallback={line} />
                </span>
              </span>
            );
          })}
        </code>
      </pre>
    </div>
  );
}

function questionAbout(target: Target) {
  if (target.question) return target.question;
  if (!target.range) return `Explain what ${target.path} does.`;
  const [start, end] = target.range;
  return start === end
    ? `Explain the code around line ${start} of ${target.path}.`
    : `Explain what lines ${start}-${end} of ${target.path} do.`;
}

export function Inspector({
  repo,
  target,
  group,
  onSelect,
  onClose,
  onAsk,
}: {
  repo: Repo | null;
  target: Target | null;
  group: Target[];
  onSelect: (target: Target) => void;
  onClose: () => void;
  onAsk?: (question: string) => void;
}) {
  const [snippet, setSnippet] = useState<{ key: string; text: string } | null>(
    null,
  );
  const remember = useCallback(
    (key: string, text: string) =>
      setSnippet((current) =>
        current?.key === key && current.text === text ? current : { key, text },
      ),
    [],
  );

  if (!target || !repo) {
    return (
      <div className="flex min-h-0 flex-1 flex-col">
        <div className="flex h-10 shrink-0 items-center justify-between border-b border-line pr-1 pl-4">
          <h2 className="text-control font-medium text-fg2">Inspector</h2>
          <IconButton label="Close inspector" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>
        <div className="flex flex-1 flex-col items-center justify-center px-8 text-center">
          <p className="text-ui text-fg2">
            Select a citation to see the exact lines it points to.
          </p>
          <p className="mt-2 flex items-center gap-1 text-control text-fg3">
            Open any file from the tree or with <ModKbd letter="K" />
          </p>
        </div>
      </div>
    );
  }

  const index = group.findIndex((item) => item.key === target.key);
  const slash = target.path.lastIndexOf("/");
  const dir = slash === -1 ? "" : target.path.slice(0, slash + 1);
  const file = target.path.slice(slash + 1);
  const verdict =
    target.state === "verified" ||
    target.state === "trimmed" ||
    target.state === "unverified"
      ? verdicts[target.state]
      : null;
  const copyText = snippet?.key === target.key ? snippet.text : null;

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line px-4 pt-3 pb-3">
        <div className="flex items-start gap-2">
          <div className="min-w-0 flex-1">
            {dir && (
              <p className="truncate font-mono text-meta text-fg3" title={dir}>
                {dir}
              </p>
            )}
            <h2
              className="truncate font-mono text-ui font-medium text-fg"
              title={target.path}
            >
              {file}
            </h2>
            <p className="mt-0.5 font-mono text-meta text-fg2 tabular-nums">
              {target.range
                ? `Lines ${rangeLabel({ startLine: target.range[0], endLine: target.range[1] })}`
                : "Whole file"}
              {target.label ? ` · ${target.label}` : ""}
            </p>
          </div>
          {group.length > 1 && index !== -1 && (
            <div className="flex shrink-0 items-center">
              <IconButton
                label="Previous citation"
                disabled={index === 0}
                onClick={() => onSelect(group[index - 1])}
              >
                <ChevronLeftIcon size={14} />
              </IconButton>
              <span className="min-w-9 text-center font-mono text-meta text-fg3 tabular-nums">
                {index + 1}/{group.length}
              </span>
              <IconButton
                label="Next citation"
                disabled={index === group.length - 1}
                onClick={() => onSelect(group[index + 1])}
              >
                <ChevronRightIcon size={14} />
              </IconButton>
            </div>
          )}
          <IconButton label="Close inspector" onClick={onClose}>
            <CloseIcon />
          </IconButton>
        </div>

        {(target.claim || verdict) && (
          <div className="mt-3 space-y-2">
            {target.claim && (
              <p className="text-prose text-fg">{target.claim}</p>
            )}
            {verdict && (
              <p className="flex items-start gap-1.5 text-control text-fg2">
                <span className="mt-px">{verdict.icon}</span>
                {verdict.text}
              </p>
            )}
          </div>
        )}

        <div className="mt-3 flex flex-wrap gap-2">
          {copyText !== null && (
            <CopyButton
              showLabel
              text={copyText}
              label={target.range ? "Copy snippet" : "Copy file"}
            />
          )}
          <a
            href={githubUrl(repo, target)}
            target="_blank"
            rel="noopener noreferrer"
            className={buttonClass("secondary")}
          >
            Open in GitHub
            <ExternalIcon />
            <span className="sr-only">(opens in a new tab)</span>
          </a>
          {onAsk && (
            <Button onClick={() => onAsk(questionAbout(target))}>
              Ask about{" "}
              {target.question
                ? target.label
                : target.range
                  ? "these lines"
                  : "this file"}
            </Button>
          )}
        </div>
      </div>
      <CodeView
        key={target.path}
        repoId={repo.id}
        target={target}
        onLoaded={remember}
      />
    </div>
  );
}
