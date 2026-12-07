"use client";

import { useEffect, useRef } from "react";
import type { Dependency, Endpoint, Repo } from "@/lib/api/contract";
import { Skeleton } from "@/components/ui/Skeleton";
import { TurnView } from "./Answer";
import { shortSha } from "./TopBar";
import type { Target, Turn } from "./types";

function Overview({
  repo,
  endpoints,
  dependencies,
}: {
  repo: Repo | null;
  endpoints: Endpoint[] | null;
  dependencies: Dependency[] | null;
}) {
  const name = repo?.fullName.split("/").pop();
  const facts = repo
    ? [
        { label: "Files", value: repo.fileCount.toLocaleString("en-US") },
        {
          label: "Endpoints",
          value: endpoints?.length.toLocaleString("en-US"),
        },
        {
          label: "Dependencies",
          value: dependencies?.length.toLocaleString("en-US"),
        },
        { label: "Commit", value: shortSha(repo.commitSha) },
      ]
    : [];

  return (
    <div className="pt-[10vh] pb-10">
      {repo ? (
        <h1 className="text-title font-semibold text-fg">Ask about {name}</h1>
      ) : (
        <Skeleton className="h-7 w-72" />
      )}
      <p className="mt-3 max-w-[62ch] text-prose text-fg2">
        Answers come from the indexed code and cite exact files and line ranges.
        Every citation is checked against the indexed commit before it is marked
        verified, and selecting one opens the cited lines beside the answer.
      </p>
      {repo && (
        <dl className="mt-6 flex flex-wrap gap-x-8 gap-y-3">
          {facts.map((fact) => (
            <div key={fact.label}>
              <dt className="text-meta text-fg3">{fact.label}</dt>
              <dd className="mt-0.5 font-mono text-ui text-fg tabular-nums">
                {fact.value ?? "—"}
              </dd>
            </div>
          ))}
        </dl>
      )}
    </div>
  );
}

export function Thread({
  repo,
  endpoints,
  dependencies,
  turns,
  selectedKey,
  onSelect,
  onRetry,
  onRate,
}: {
  repo: Repo | null;
  endpoints: Endpoint[] | null;
  dependencies: Dependency[] | null;
  turns: Turn[];
  selectedKey: string | null;
  onSelect: (target: Target, group: Target[]) => void;
  onRetry: (turn: Turn) => void;
  onRate: (turn: Turn, score: 1 | -1) => void;
}) {
  const scroller = useRef<HTMLDivElement>(null);
  const stick = useRef(true);
  const count = useRef(turns.length);
  const last = turns[turns.length - 1];

  useEffect(() => {
    const element = scroller.current;
    if (!element) return;
    if (turns.length > count.current) stick.current = true;
    count.current = turns.length;
    if (stick.current) element.scrollTop = element.scrollHeight;
  }, [turns]);

  return (
    <div
      ref={scroller}
      onScroll={() => {
        const element = scroller.current;
        if (!element) return;
        stick.current =
          element.scrollHeight - element.scrollTop - element.clientHeight < 96;
      }}
      className="min-h-0 flex-1 overflow-y-auto max-[899px]:overflow-visible"
    >
      <div className="mx-auto max-w-[760px] px-6 max-[599px]:px-4">
        {turns.length === 0 ? (
          <Overview
            repo={repo}
            endpoints={endpoints}
            dependencies={dependencies}
          />
        ) : (
          turns.map((turn) => (
            <TurnView
              key={turn.id}
              turn={turn}
              selectedKey={selectedKey}
              onSelect={onSelect}
              onRetry={onRetry}
              onRate={onRate}
            />
          ))
        )}
      </div>
      <p className="sr-only" aria-live="polite">
        {last?.status === "done"
          ? "Answer ready"
          : last?.status === "refused"
            ? "The question was not answered"
            : last?.status === "error"
              ? "The answer failed"
              : ""}
      </p>
    </div>
  );
}
