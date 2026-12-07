"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type RefObject } from "react";
import { api } from "@/lib/api/client";
import type { Repo } from "@/lib/api/contract";
import { IconButton } from "@/components/ui/IconButton";
import { ModKbd, useModKey } from "@/components/ui/Kbd";
import { Skeleton } from "@/components/ui/Skeleton";
import { StatusPill } from "@/components/ui/StatusPill";
import { ThemeToggle } from "@/components/ui/ThemeToggle";
import {
  ChevronDownIcon,
  ExternalIcon,
  LogoMark,
  PanelLeftIcon,
  PanelRightIcon,
  RepoIcon,
  SearchIcon,
} from "@/components/ui/icons";

export const shortSha = (sha: string) =>
  /^[0-9a-f]{40}$/i.test(sha) ? sha.slice(0, 7) : sha;

export function Wordmark() {
  return (
    <Link
      href="/"
      className="flex h-7 shrink-0 items-center gap-2 rounded-md px-1 text-ui font-semibold tracking-[-0.02em] text-fg"
    >
      <LogoMark />
      <span className="max-[599px]:sr-only">CodeAtlas</span>
    </Link>
  );
}

export function MockBadge() {
  if (api.mode !== "mock") return null;
  return (
    <span
      title="Answers, files and timings come from bundled spring-petclinic fixtures. Set NEXT_PUBLIC_API_MODE=live to use the backend."
      className="inline-flex h-5.5 shrink-0 items-center rounded-full border border-dashed border-line2 px-2 text-meta whitespace-nowrap text-fg3 max-[767px]:hidden"
    >
      Mock data
    </span>
  );
}

export function PlainHeader() {
  return (
    <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-pane px-3">
      <Wordmark />
      <MockBadge />
      <div className="flex-1" />
      <ThemeToggle />
    </header>
  );
}

function RepoSwitcher({ repo }: { repo: Repo }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!open) return;
    const outside = (event: PointerEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape") return;
      setOpen(false);
      button.current?.focus();
    };
    document.addEventListener("pointerdown", outside);
    document.addEventListener("keydown", escape);
    return () => {
      document.removeEventListener("pointerdown", outside);
      document.removeEventListener("keydown", escape);
    };
  }, [open]);

  const item =
    "flex h-8 items-center gap-2 rounded-md px-2 text-ui text-fg2 transition-colors duration-150 ease-out hover:bg-raised hover:text-fg";

  return (
    <div ref={root} className="relative min-w-0">
      <button
        ref={button}
        type="button"
        aria-expanded={open}
        aria-controls="repo-menu"
        onClick={() => setOpen((value) => !value)}
        className="flex h-7 max-w-full min-w-0 cursor-pointer items-center gap-1.5 rounded-md px-2 font-mono text-control text-fg transition-colors duration-150 ease-out hover:bg-raised"
      >
        <span className="sr-only">Repository: </span>
        <span className="truncate">{repo.fullName}</span>
        <span className="shrink-0 text-fg3 max-[767px]:hidden">
          @{shortSha(repo.commitSha)}
        </span>
        <ChevronDownIcon className="text-fg3" />
      </button>
      {open && (
        <div
          id="repo-menu"
          className="absolute top-9 left-0 z-30 w-72 rounded-lg border border-line2 bg-pane p-1.5 shadow-[0_12px_32px_rgb(0_0_0/0.28)]"
        >
          <p className="px-2 pt-1 pb-2 font-mono text-meta text-fg3">
            {repo.fullName} · commit {shortSha(repo.commitSha)}
          </p>
          <a
            href={`https://github.com/${repo.fullName}/tree/${repo.commitSha}`}
            target="_blank"
            rel="noopener noreferrer"
            className={item}
          >
            <ExternalIcon size={14} />
            Open on GitHub
          </a>
          <Link href="/" className={item}>
            <RepoIcon />
            Index another repository
          </Link>
        </div>
      )}
    </div>
  );
}

export function TopBar({
  repo,
  treeOpen,
  inspectorOpen,
  onToggleTree,
  onToggleInspector,
  onOpenPalette,
  paletteTrigger,
}: {
  repo: Repo | null;
  treeOpen: boolean;
  inspectorOpen: boolean;
  onToggleTree: () => void;
  onToggleInspector: () => void;
  onOpenPalette: () => void;
  paletteTrigger: RefObject<HTMLButtonElement | null>;
}) {
  const mod = useModKey();
  return (
    <header className="flex h-12 shrink-0 items-center gap-1.5 border-b border-line bg-pane px-2">
      <IconButton
        label={treeOpen ? "Hide file tree" : "Show file tree"}
        aria-expanded={treeOpen}
        aria-controls="file-tree"
        title={`${treeOpen ? "Hide" : "Show"} file tree (${mod === "⌘" ? "⌘B" : "Ctrl B"})`}
        onClick={onToggleTree}
      >
        <PanelLeftIcon />
      </IconButton>
      <Wordmark />
      <span aria-hidden="true" className="mx-1 h-4 w-px shrink-0 bg-line" />
      {repo ? (
        <>
          <RepoSwitcher repo={repo} />
          <StatusPill status={repo.status} fileCount={repo.fileCount} />
        </>
      ) : (
        <Skeleton className="h-4 w-56" />
      )}
      <MockBadge />
      <div className="min-w-2 flex-1" />
      <button
        ref={paletteTrigger}
        type="button"
        onClick={onOpenPalette}
        aria-haspopup="dialog"
        aria-keyshortcuts="Control+K Meta+K"
        className="flex h-7 w-[260px] shrink cursor-pointer items-center gap-2 rounded-md border border-line2 bg-bg px-2 text-control text-fg3 transition-colors duration-150 ease-out hover:border-fg3 hover:text-fg2 max-[1023px]:w-[200px] max-[699px]:w-7 max-[699px]:justify-center max-[699px]:px-0"
      >
        <SearchIcon />
        <span className="flex-1 truncate text-left max-[699px]:sr-only">
          Search files, symbols, endpoints
        </span>
        <span className="max-[699px]:hidden">
          <ModKbd letter="K" />
        </span>
      </button>
      <ThemeToggle />
      <IconButton
        label={inspectorOpen ? "Hide inspector" : "Show inspector"}
        aria-expanded={inspectorOpen}
        aria-controls="inspector"
        onClick={onToggleInspector}
      >
        <PanelRightIcon />
      </IconButton>
    </header>
  );
}
