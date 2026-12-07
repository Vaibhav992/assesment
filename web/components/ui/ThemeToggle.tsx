"use client";

import { useSyncExternalStore } from "react";
import { IconButton } from "./IconButton";
import { MoonIcon, SunIcon } from "./icons";

type Theme = "dark" | "light";

function subscribe(onChange: () => void) {
  const observer = new MutationObserver(onChange);
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ["data-theme"],
  });
  return () => observer.disconnect();
}

function readTheme(): Theme {
  return document.documentElement.dataset.theme === "light" ? "light" : "dark";
}

function toggleTheme() {
  const next: Theme = readTheme() === "light" ? "dark" : "light";
  document.documentElement.dataset.theme = next;
  document.cookie = `codeatlas-theme=${next}; path=/; max-age=31536000; samesite=lax`;
}

export function ThemeToggle() {
  const theme = useSyncExternalStore(subscribe, readTheme, () => null);
  const label =
    theme === null
      ? "Switch theme"
      : `Switch to ${theme === "light" ? "dark" : "light"} theme`;

  return (
    <IconButton label={label} onClick={toggleTheme}>
      <SunIcon className="light:hidden" />
      <MoonIcon className="hidden light:block" />
    </IconButton>
  );
}
