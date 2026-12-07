"use client";

import { useCallback, useSyncExternalStore } from "react";

export interface PaneState {
  tree: number;
  inspector: number;
  treeOpen: boolean;
  inspectorOpen: boolean;
}

export const paneLimits = {
  tree: { min: 200, max: 400 },
  inspector: { min: 360, max: 640 },
};

const defaults: PaneState = {
  tree: 240,
  inspector: 420,
  treeOpen: true,
  inspectorOpen: true,
};

const storageKey = "codeatlas-panes";
const listeners = new Set<() => void>();
let cachedRaw: string | null | undefined;
let cached = defaults;

const clamp = (value: unknown, min: number, max: number, fallback: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? Math.min(max, Math.max(min, value))
    : fallback;

function readPanes(): PaneState {
  let raw: string | null;
  try {
    raw = localStorage.getItem(storageKey);
  } catch {
    return cached;
  }
  if (raw === cachedRaw) return cached;
  cachedRaw = raw;
  try {
    const saved = JSON.parse(raw ?? "{}") as Partial<PaneState>;
    cached = {
      tree: clamp(
        saved.tree,
        paneLimits.tree.min,
        paneLimits.tree.max,
        defaults.tree,
      ),
      inspector: clamp(
        saved.inspector,
        paneLimits.inspector.min,
        paneLimits.inspector.max,
        defaults.inspector,
      ),
      treeOpen: saved.treeOpen ?? defaults.treeOpen,
      inspectorOpen: saved.inspectorOpen ?? defaults.inspectorOpen,
    };
  } catch {
    cached = defaults;
  }
  return cached;
}

function subscribePanes(onChange: () => void) {
  listeners.add(onChange);
  window.addEventListener("storage", onChange);
  return () => {
    listeners.delete(onChange);
    window.removeEventListener("storage", onChange);
  };
}

export function usePanes() {
  const panes = useSyncExternalStore(subscribePanes, readPanes, () => defaults);
  const update = useCallback((patch: Partial<PaneState>) => {
    const next = { ...readPanes(), ...patch };
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      cached = next;
    }
    listeners.forEach((listener) => listener());
  }, []);
  return [panes, update] as const;
}

export function useMedia(query: string, serverValue = false) {
  return useSyncExternalStore(
    (onChange) => {
      const list = window.matchMedia(query);
      list.addEventListener("change", onChange);
      return () => list.removeEventListener("change", onChange);
    },
    () => window.matchMedia(query).matches,
    () => serverValue,
  );
}
