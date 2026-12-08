"use client";

import { useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { TreeNode } from "@/lib/api/contract";
import { Skeleton } from "@/components/ui/Skeleton";
import {
  ChevronRightIcon,
  CloseIcon,
  FileIcon,
  SearchIcon,
} from "@/components/ui/icons";

interface Row {
  path: string;
  name: string;
  kind: "dir" | "file";
  depth: number;
  open: boolean;
  parent: string | null;
  position: number;
  size: number;
}

function compact(node: TreeNode) {
  let dir = node;
  let name = node.name;
  while (
    dir.kind === "dir" &&
    dir.children?.length === 1 &&
    dir.children[0].kind === "dir"
  ) {
    dir = dir.children[0];
    name = `${name}/${dir.name}`;
  }
  return { node: dir, name };
}

function ancestors(path: string) {
  const parts = path.split("/");
  return parts
    .slice(0, -1)
    .map((_, index) => parts.slice(0, index + 1).join("/"));
}

function initialExpanded(tree: TreeNode, hot: string[]) {
  const open = new Set<string>();
  const visit = (node: TreeNode, depth: number) => {
    const { node: dir } = compact(node);
    if (dir.kind !== "dir" || depth > 2) return;
    open.add(dir.path);
    dir.children?.forEach((child) => visit(child, depth + 1));
  };
  tree.children?.forEach((child) => {
    if (child.kind === "dir" && !child.name.startsWith(".")) visit(child, 0);
  });
  hot.forEach((path) => ancestors(path).forEach((dir) => open.add(dir)));
  return open;
}

function buildRows(tree: TreeNode, expanded: Set<string>, query: string) {
  const q = query.trim().toLowerCase();
  const rows: Row[] = [];
  const matches = (node: TreeNode): boolean =>
    node.kind === "file"
      ? node.path.toLowerCase().includes(q)
      : (node.children ?? []).some(matches);

  const visit = (
    siblings: TreeNode[],
    depth: number,
    parent: string | null,
  ) => {
    const shown = q ? siblings.filter(matches) : siblings;
    shown.forEach((child, index) => {
      const { node, name } = compact(child);
      const open = node.kind === "dir" && (q ? true : expanded.has(node.path));
      rows.push({
        path: node.path,
        name,
        kind: node.kind,
        depth,
        open,
        parent,
        position: index + 1,
        size: shown.length,
      });
      if (open) visit(node.children ?? [], depth + 1, node.path);
    });
  };
  visit(tree.children ?? [], 0, null);
  return rows;
}

export function FileTree({
  tree,
  error,
  selectedPath,
  heat,
  onOpenFile,
}: {
  tree: TreeNode | null;
  error: string | null;
  selectedPath: string | null;
  heat: Map<string, number>;
  onOpenFile: (path: string) => void;
}) {
  const [filter, setFilter] = useState("");
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [seenTree, setSeenTree] = useState<TreeNode | null>(null);
  const [seenSelected, setSeenSelected] = useState<string | null>(null);
  const [seenHeat, setSeenHeat] = useState(heat);
  const [active, setActive] = useState<string | null>(null);
  const rowRefs = useRef(new Map<string, HTMLDivElement>());
  const filterRef = useRef<HTMLInputElement>(null);

  if (tree !== seenTree) {
    setSeenTree(tree);
    if (tree) setExpanded(initialExpanded(tree, [...heat.keys()]));
  }
  if (selectedPath !== seenSelected) {
    setSeenSelected(selectedPath);
    if (selectedPath) {
      setExpanded(
        (current) => new Set([...current, ...ancestors(selectedPath)]),
      );
      setActive(selectedPath);
    }
  }
  if (heat !== seenHeat) {
    setSeenHeat(heat);
    setExpanded(
      (current) =>
        new Set([
          ...current,
          ...[...heat.keys()].flatMap((path) => ancestors(path)),
        ]),
    );
  }

  const rows = useMemo(
    () => (tree ? buildRows(tree, expanded, filter) : []),
    [tree, expanded, filter],
  );
  const focusable =
    rows.find((row) => row.path === active)?.path ??
    rows.find((row) => row.path === selectedPath)?.path ??
    rows[0]?.path;

  function focusRow(path: string | undefined) {
    if (!path) return;
    setActive(path);
    rowRefs.current.get(path)?.focus();
  }

  function toggle(path: string, open?: boolean) {
    setExpanded((current) => {
      const next = new Set(current);
      const shouldOpen = open ?? !next.has(path);
      if (shouldOpen) next.add(path);
      else next.delete(path);
      return next;
    });
  }

  function activate(row: Row) {
    setActive(row.path);
    if (row.kind === "dir") {
      if (!filter) toggle(row.path);
    } else onOpenFile(row.path);
  }

  function onKey(
    event: KeyboardEvent<HTMLDivElement>,
    row: Row,
    index: number,
  ) {
    const key = event.key;
    if (key === "ArrowDown") focusRow(rows[index + 1]?.path);
    else if (key === "ArrowUp") {
      if (index === 0) filterRef.current?.focus();
      else focusRow(rows[index - 1]?.path);
    } else if (key === "Home") focusRow(rows[0]?.path);
    else if (key === "End") focusRow(rows[rows.length - 1]?.path);
    else if (key === "ArrowRight") {
      if (row.kind !== "dir") return;
      if (!row.open) toggle(row.path, true);
      else focusRow(rows[index + 1]?.path);
    } else if (key === "ArrowLeft") {
      if (row.kind === "dir" && row.open && !filter) toggle(row.path, false);
      else focusRow(row.parent ?? undefined);
    } else if (key === "Enter" || key === " ") activate(row);
    else return;
    event.preventDefault();
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <div className="shrink-0 border-b border-line p-2">
        <label className="relative flex items-center">
          <span className="sr-only">Filter files</span>
          <SearchIcon
            className="pointer-events-none absolute left-2 text-fg3"
            size={13}
          />
          <input
            ref={filterRef}
            type="text"
            value={filter}
            onChange={(event) => setFilter(event.target.value)}
            onKeyDown={(event) => {
              if (event.key === "ArrowDown") {
                event.preventDefault();
                focusRow(rows[0]?.path);
              }
              if (event.key === "Escape" && filter) {
                event.preventDefault();
                setFilter("");
              }
            }}
            placeholder="Filter files"
            spellCheck={false}
            autoComplete="off"
            className="h-7 w-full rounded-md border border-line2 bg-bg pr-7 pl-7 font-mono text-control text-fg transition-colors duration-150 ease-out outline-none hover:border-fg3 focus-visible:border-acc"
          />
          {filter && (
            <button
              type="button"
              aria-label="Clear filter"
              onClick={() => {
                setFilter("");
                filterRef.current?.focus();
              }}
              className="absolute right-1 inline-flex size-6 cursor-pointer items-center justify-center rounded text-fg3 hover:text-fg"
            >
              <CloseIcon size={12} />
            </button>
          )}
        </label>
      </div>

      {error ? (
        <div className="p-4 text-ui text-fg2" role="alert">
          <p className="font-medium text-fg">
            Couldn&apos;t load the file tree
          </p>
          <p className="mt-1 text-control text-fg3">{error}</p>
        </div>
      ) : !tree ? (
        <div
          className="space-y-2 p-3"
          aria-busy="true"
          aria-label="Loading files"
        >
          {[72, 56, 64, 48, 80, 52, 60].map((width, index) => (
            <Skeleton
              key={index}
              className="h-3.5"
              style={{ width: `${width}%` }}
            />
          ))}
        </div>
      ) : rows.length === 0 ? (
        <p className="p-4 text-ui text-fg3">
          No files match <span className="font-mono text-fg2">{filter}</span>
        </p>
      ) : (
        <div
          role="tree"
          aria-label="Repository files"
          className="relative min-h-0 flex-1 overflow-y-auto py-1"
        >
          {rows.map((row, index) => {
            const count = heat.get(row.path);
            const selected = row.path === selectedPath;
            return (
              <div
                key={row.path}
                ref={(element) => {
                  if (element) rowRefs.current.set(row.path, element);
                  else rowRefs.current.delete(row.path);
                }}
                role="treeitem"
                aria-level={row.depth + 1}
                aria-posinset={row.position}
                aria-setsize={row.size}
                aria-expanded={row.kind === "dir" ? row.open : undefined}
                aria-selected={row.kind === "file" ? selected : undefined}
                tabIndex={row.path === focusable ? 0 : -1}
                title={row.path}
                onClick={() => activate(row)}
                onFocus={() => setActive(row.path)}
                onKeyDown={(event) => onKey(event, row, index)}
                style={{ paddingLeft: 8 + row.depth * 12 }}
                className={`mx-1 flex h-6 cursor-pointer items-center gap-1.5 rounded pr-2 font-mono text-code whitespace-nowrap transition-colors duration-150 ease-out outline-none focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-acc ${
                  selected
                    ? "bg-acctint text-fg"
                    : "text-fg2 hover:bg-raised hover:text-fg"
                }`}
              >
                {row.kind === "dir" ? (
                  <ChevronRightIcon
                    size={12}
                    className={`text-fg3 transition-transform duration-150 ease-out ${row.open ? "rotate-90" : ""}`}
                  />
                ) : (
                  <FileIcon
                    size={12}
                    className={count ? "text-acc" : "text-fg3"}
                  />
                )}
                <span className="min-w-0 flex-1 truncate">{row.name}</span>
                {count ? (
                  <>
                    <span
                      aria-hidden="true"
                      className="inline-flex h-4 min-w-4 shrink-0 items-center justify-center rounded bg-acctint px-1 font-sans text-meta leading-none font-medium text-acc tabular-nums"
                    >
                      {count}
                    </span>
                    <span className="sr-only">
                      , cited {count} {count === 1 ? "time" : "times"}
                    </span>
                  </>
                ) : null}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
