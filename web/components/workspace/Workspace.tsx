"use client";

import Link from "next/link";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { api } from "@/lib/api/client";
import type {
  Citation,
  Dependency,
  Endpoint,
  Repo,
  TreeNode,
} from "@/lib/api/contract";
import { buttonClass } from "@/components/ui/Button";
import { CommandPalette } from "./CommandPalette";
import { FileTree } from "./FileTree";
import { Inspector } from "./Inspector";
import { paneLimits, useMedia, usePanes } from "./layout";
import { PromptBar } from "./PromptBar";
import { ResizeHandle } from "./ResizeHandle";
import { Thread } from "./Thread";
import { PlainHeader, TopBar } from "./TopBar";
import {
  citationTarget,
  fileTarget,
  type Selection,
  type Target,
  type Turn,
} from "./types";
import { useThread } from "./useThread";

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong.";

const databaseHint =
  /jpa|hibernate|jdbc|sql|h2database|postgres|mysql|mongo|redis|prisma|sqlalchemy|typeorm|sequelize|mongoose|gorm/i;

function startersFor(
  endpoints: Endpoint[] | null,
  dependencies: Dependency[] | null,
) {
  const list: string[] = [];
  if (endpoints?.length) list.push("List all REST endpoints");
  if (dependencies?.some((dependency) => databaseHint.test(dependency.name))) {
    list.push("Which database does it use?");
  } else if (dependencies?.length) {
    list.push("What are the main dependencies?");
  }
  const post = endpoints?.find((endpoint) => endpoint.method === "POST");
  if (post) list.push(`What happens on POST ${post.path}?`);
  if (list.length < 3) list.push("Where is input validated?");
  if (list.length < 3) list.push("Where does the application start?");
  return list.slice(0, 3);
}

function promptBlock(repo: Repo | null) {
  if (!repo) return "Loading the repository…";
  if (repo.status === "indexing")
    return "Indexing is still running. Questions open when it finishes.";
  if (repo.status === "failed")
    return "Indexing failed. Index the repository again to ask questions.";
  return null;
}

export function Workspace({ repoId }: { repoId: string }) {
  const [repo, setRepo] = useState<Repo | null>(null);
  const [repoError, setRepoError] = useState<string | null>(null);
  const [tree, setTree] = useState<TreeNode | null>(null);
  const [treeError, setTreeError] = useState<string | null>(null);
  const [endpoints, setEndpoints] = useState<Endpoint[] | null>(null);
  const [dependencies, setDependencies] = useState<Dependency[] | null>(null);
  const [selection, setSelection] = useState<Selection | null>(null);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [stacked, setStacked] = useState({ tree: false, inspector: false });
  const [panes, setPanes] = usePanes();
  const narrow = useMedia("(max-width: 899px)");
  const compact = useMedia("(max-width: 1179px)");
  const promptRef = useRef<HTMLTextAreaElement>(null);
  const paletteTrigger = useRef<HTMLButtonElement>(null);
  const inspectorRef = useRef<HTMLElement>(null);

  useEffect(() => {
    let live = true;
    api.getRepo(repoId).then(
      (value) => live && setRepo(value),
      (error) => live && setRepoError(messageOf(error)),
    );
    api.getTree(repoId).then(
      (value) => live && setTree(value),
      (error) => live && setTreeError(messageOf(error)),
    );
    api.getEndpoints(repoId).then(
      (value) => live && setEndpoints(value),
      () => live && setEndpoints([]),
    );
    api.getDependencies(repoId).then(
      (value) => live && setDependencies(value),
      () => live && setDependencies([]),
    );
    return () => {
      live = false;
    };
  }, [repoId]);

  const treeOpen = narrow ? stacked.tree : panes.treeOpen;
  const inspectorOpen = narrow ? stacked.inspector : panes.inspectorOpen;

  const toggleTree = useCallback(() => {
    if (narrow) setStacked((value) => ({ ...value, tree: !value.tree }));
    else setPanes({ treeOpen: !panes.treeOpen });
  }, [narrow, panes.treeOpen, setPanes]);

  const toggleInspector = useCallback(() => {
    if (narrow)
      setStacked((value) => ({ ...value, inspector: !value.inspector }));
    else setPanes({ inspectorOpen: !panes.inspectorOpen });
  }, [narrow, panes.inspectorOpen, setPanes]);

  const open = useCallback(
    (target: Target, group: Target[], fromAnswer = false) => {
      setSelection({ target, group });
      if (narrow) {
        setStacked((value) => ({ ...value, inspector: true }));
        requestAnimationFrame(() =>
          inspectorRef.current?.scrollIntoView({ block: "start" }),
        );
        return;
      }
      setPanes({
        inspectorOpen: true,
        treeOpen: fromAnswer && compact ? false : panes.treeOpen,
      });
    },
    [narrow, compact, panes.treeOpen, setPanes],
  );

  const onCitations = useCallback(
    (turn: Turn, citations: Citation[]) => {
      if (!citations.length || narrow || !panes.inspectorOpen) return;
      const group = citations.map((citation) => citationTarget(turn, citation));
      setSelection({ target: group[0], group });
    },
    [narrow, panes.inspectorOpen],
  );

  const { turns, streaming, ask, stop, retry, rate } = useThread(
    repoId,
    onCitations,
  );

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (!(event.metaKey || event.ctrlKey) || event.altKey) return;
      const key = event.key.toLowerCase();
      if (key === "k") {
        event.preventDefault();
        setPaletteOpen((value) => !value);
      } else if (key === "b") {
        event.preventDefault();
        toggleTree();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [toggleTree]);

  const focusTurn = useMemo(() => {
    const key = selection?.target.key;
    const owner = key
      ? turns.find((turn) => key.startsWith(`${turn.id}:`))
      : undefined;
    return owner ?? [...turns].reverse().find((turn) => turn.citations?.length);
  }, [selection, turns]);

  const focusCitations = focusTurn?.citations;
  const heat = useMemo(() => {
    const counts = new Map<string, number>();
    for (const citation of focusCitations ?? []) {
      counts.set(citation.path, (counts.get(citation.path) ?? 0) + 1);
    }
    return counts;
  }, [focusCitations]);

  const starters = useMemo(
    () => startersFor(endpoints, dependencies),
    [endpoints, dependencies],
  );

  if (repoError) {
    return (
      <div className="flex min-h-dvh flex-col">
        <PlainHeader />
        <main className="mx-auto w-full max-w-[520px] px-6 pt-[18vh]">
          <h1 className="text-title font-semibold text-fg">
            This repository isn&apos;t available
          </h1>
          <p className="mt-3 text-prose text-fg2">{repoError}</p>
          <Link href="/" className={buttonClass("primary", "lg", "mt-6")}>
            Index a repository
          </Link>
        </main>
      </div>
    );
  }

  return (
    <div className="relative flex h-dvh flex-col overflow-hidden max-[899px]:h-auto max-[899px]:min-h-dvh max-[899px]:overflow-visible">
      <a
        href="#prompt"
        className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-50 focus:rounded-md focus:border focus:border-acc focus:bg-pane focus:px-3 focus:py-1.5 focus:text-ui"
      >
        Skip to the question box
      </a>
      <TopBar
        repo={repo}
        treeOpen={treeOpen}
        inspectorOpen={inspectorOpen}
        onToggleTree={toggleTree}
        onToggleInspector={toggleInspector}
        onOpenPalette={() => setPaletteOpen(true)}
        paletteTrigger={paletteTrigger}
      />
      <div className="flex min-h-0 flex-1 max-[899px]:flex-col">
        {treeOpen && (
          <aside
            id="file-tree"
            aria-label="Files"
            style={narrow ? undefined : { width: panes.tree }}
            className="flex min-h-0 shrink-0 flex-col bg-pane max-[899px]:h-[45dvh] max-[899px]:border-b max-[899px]:border-line"
          >
            <FileTree
              tree={tree}
              error={treeError}
              selectedPath={selection?.target.path ?? null}
              heat={heat}
              onOpenFile={(path) => open(fileTarget(path), [])}
            />
          </aside>
        )}
        {treeOpen && !narrow && (
          <ResizeHandle
            label="Resize file tree"
            controls="file-tree"
            value={panes.tree}
            min={paneLimits.tree.min}
            max={paneLimits.tree.max}
            onChange={(width) => setPanes({ tree: width })}
          />
        )}
        <main className="flex min-h-0 min-w-0 flex-1 flex-col max-[899px]:min-h-[70dvh]">
          <Thread
            repo={repo}
            tree={tree}
            endpoints={endpoints}
            dependencies={dependencies}
            turns={turns}
            selectedKey={selection?.target.key ?? null}
            onSelect={(target, group) => open(target, group, true)}
            onRetry={retry}
            onRate={rate}
          />
          <PromptBar
            inputRef={promptRef}
            repoName={repo?.fullName.split("/").pop() ?? null}
            disabledReason={promptBlock(repo)}
            streaming={streaming}
            starters={starters}
            onAsk={(question) => void ask(question)}
            onStop={stop}
          />
        </main>
        {inspectorOpen && !narrow && (
          <ResizeHandle
            label="Resize inspector"
            controls="inspector"
            value={panes.inspector}
            min={paneLimits.inspector.min}
            max={paneLimits.inspector.max}
            invert
            onChange={(width) => setPanes({ inspector: width })}
          />
        )}
        {inspectorOpen && (
          <aside
            ref={inspectorRef}
            id="inspector"
            aria-label="Citation inspector"
            style={narrow ? undefined : { width: panes.inspector }}
            className="flex min-h-0 shrink-0 flex-col bg-pane max-[899px]:h-[80dvh] max-[899px]:border-t max-[899px]:border-line"
          >
            <Inspector
              repo={repo}
              target={selection?.target ?? null}
              group={selection?.group ?? []}
              onSelect={(target) =>
                setSelection((current) =>
                  current ? { ...current, target } : current,
                )
              }
              onClose={toggleInspector}
              onAsk={
                promptBlock(repo) === null && !streaming
                  ? (question) => void ask(question)
                  : undefined
              }
            />
          </aside>
        )}
      </div>
      <CommandPalette
        open={paletteOpen}
        onClose={() => setPaletteOpen(false)}
        tree={tree}
        endpoints={endpoints}
        onOpen={(target) => open(target, [])}
      />
    </div>
  );
}
