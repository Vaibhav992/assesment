"use client";

import { useSyncExternalStore, type ReactNode } from "react";

export function Kbd({ children }: { children: ReactNode }) {
  return (
    <kbd className="inline-flex h-4.5 min-w-4.5 items-center justify-center rounded border border-line2 px-1 font-sans text-meta leading-none font-medium text-fg3">
      {children}
    </kbd>
  );
}

const subscribe = () => () => {};

export function useModKey(): "⌘" | "Ctrl" {
  return useSyncExternalStore(
    subscribe,
    () => (/mac|iphone|ipad/i.test(navigator.userAgent) ? "⌘" : "Ctrl"),
    () => "Ctrl",
  );
}

export function ModKbd({ letter }: { letter: string }) {
  const mod = useModKey();
  return <Kbd>{mod === "⌘" ? `⌘${letter}` : `Ctrl ${letter}`}</Kbd>;
}
