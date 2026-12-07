"use client";

import { Command } from "cmdk";
import { useEffect, useMemo, useRef, useState } from "react";
import type { Endpoint, TreeNode } from "@/lib/api/contract";
import { Kbd } from "@/components/ui/Kbd";
import { FileIcon, SearchIcon } from "@/components/ui/icons";
import { fileTarget, type Target } from "./types";

interface Item {
  id: string;
  kind: "file" | "symbol" | "endpoint";
  label: string;
  detail: string;
  haystack: string;
  method?: string;
  target: Target;
}

function collectFiles(node: TreeNode | null, out: string[] = []) {
  if (!node) return out;
  if (node.kind === "file") out.push(node.path);
  node.children?.forEach((child) => collectFiles(child, out));
  return out;
}

const base = (path: string) => path.split("/").pop() ?? path;

function score(item: Item, query: string) {
  if (!query) return 1;
  const label = item.label.toLowerCase();
  if (label === query) return 4;
  if (label.startsWith(query)) return 3;
  if (label.includes(query)) return 2;
  return item.haystack.includes(query) ? 1 : 0;
}

function rank(items: Item[], query: string, limit: number) {
  return items
    .map((item) => ({ item, score: score(item, query) }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.item);
}

export function CommandPalette({
  open,
  onClose,
  tree,
  endpoints,
  onOpen,
}: {
  open: boolean;
  onClose: () => void;
  tree: TreeNode | null;
  endpoints: Endpoint[] | null;
  onOpen: (target: Target) => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      element.showModal();
      element.querySelector("input")?.focus();
    }
    if (!open && element.open) element.close();
  }, [open]);

  const files = useMemo<Item[]>(
    () =>
      collectFiles(tree).map((path) => ({
        id: `file:${path}`,
        kind: "file",
        label: base(path),
        detail: path.slice(0, path.length - base(path).length),
        haystack: path.toLowerCase(),
        target: fileTarget(path),
      })),
    [tree],
  );

  const routes = useMemo<Item[]>(
    () =>
      (endpoints ?? []).map((endpoint) => ({
        id: `endpoint:${endpoint.method}:${endpoint.path}:${endpoint.file}:${endpoint.line}`,
        kind: "endpoint",
        label: endpoint.path,
        method: endpoint.method,
        detail: `${base(endpoint.file)}:${endpoint.line}`,
        haystack:
          `${endpoint.method} ${endpoint.path} ${endpoint.handler}`.toLowerCase(),
        target: fileTarget(endpoint.file, endpoint.line),
      })),
    [endpoints],
  );

  const symbols = useMemo<Item[]>(() => {
    const seen = new Set<string>();
    return (endpoints ?? []).flatMap((endpoint): Item[] => {
      if (seen.has(endpoint.handler)) return [];
      seen.add(endpoint.handler);
      const name = endpoint.handler.split(".").slice(-2).join(".");
      return [
        {
          id: `symbol:${endpoint.handler}`,
          kind: "symbol",
          label: name,
          detail: `${base(endpoint.file)}:${endpoint.line}`,
          haystack: endpoint.handler.toLowerCase(),
          target: fileTarget(endpoint.file, endpoint.line),
        },
      ];
    });
  }, [endpoints]);

  const q = query.trim().toLowerCase();
  const groups = [
    { heading: "Files", items: rank(files, q, q ? 8 : 6) },
    { heading: "Symbols", items: rank(symbols, q, q ? 6 : 4) },
    { heading: "Endpoints", items: rank(routes, q, q ? 6 : 4) },
  ];

  function choose(item: Item) {
    onOpen(item.target);
    onClose();
  }

  return (
    <dialog
      ref={dialog}
      aria-label="Search files, symbols and endpoints"
      onClose={() => {
        setQuery("");
        onClose();
      }}
      onClick={(event) => {
        if (event.target === event.currentTarget) dialog.current?.close();
      }}
      className="mx-auto mt-[12vh] mb-auto w-[min(560px,calc(100vw-2rem))] overflow-hidden rounded-lg border border-line2 bg-pane p-0 text-fg shadow-[0_24px_64px_rgb(0_0_0/0.45)] backdrop:bg-[rgb(5_7_10/0.55)]"
    >
      {open && (
        <Command label="Command palette" shouldFilter={false} loop>
          <div className="flex items-center gap-2 border-b border-line px-3">
            <SearchIcon className="text-fg3" />
            <Command.Input
              value={query}
              onValueChange={setQuery}
              placeholder="Search files, symbols and endpoints"
              className="h-11 min-w-0 flex-1 bg-transparent text-ui text-fg outline-none focus-visible:outline-none"
            />
            <Kbd>Esc</Kbd>
          </div>
          <Command.List className="max-h-[min(400px,60dvh)] overflow-y-auto p-1.5 [&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-meta [&_[cmdk-group-heading]]:font-medium [&_[cmdk-group-heading]]:text-fg3">
            <Command.Empty className="px-3 py-8 text-center text-ui text-fg3">
              Nothing matches{" "}
              <span className="font-mono text-fg2">{query.trim()}</span>
            </Command.Empty>
            {groups.map((group) =>
              group.items.length ? (
                <Command.Group key={group.heading} heading={group.heading}>
                  {group.items.map((item) => (
                    <Command.Item
                      key={item.id}
                      value={item.id}
                      onSelect={() => choose(item)}
                      className="flex h-8 cursor-pointer items-center gap-2 rounded-md px-2 text-fg2 data-[selected=true]:bg-raised data-[selected=true]:text-fg"
                    >
                      {item.kind === "endpoint" ? (
                        <span className="w-11 shrink-0 font-mono text-meta font-medium text-acc">
                          {item.method}
                        </span>
                      ) : item.kind === "symbol" ? (
                        <span className="w-11 shrink-0 font-mono text-meta text-fg3">
                          method
                        </span>
                      ) : (
                        <span className="flex w-11 shrink-0 items-center">
                          <FileIcon className="text-fg3" />
                        </span>
                      )}
                      <span className="min-w-0 truncate font-mono text-control">
                        {item.label}
                      </span>
                      <span className="ml-auto min-w-0 shrink truncate pl-3 font-mono text-meta text-fg3">
                        {item.detail}
                      </span>
                    </Command.Item>
                  ))}
                </Command.Group>
              ) : null,
            )}
          </Command.List>
          <div className="flex items-center gap-4 border-t border-line px-3 py-2 text-meta text-fg3">
            <span className="flex items-center gap-1">
              <Kbd>↑</Kbd>
              <Kbd>↓</Kbd> move
            </span>
            <span className="flex items-center gap-1">
              <Kbd>Enter</Kbd> open in inspector
            </span>
          </div>
        </Command>
      )}
    </dialog>
  );
}
