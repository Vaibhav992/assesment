"use client";

import { useEffect, useState } from "react";
import { Button } from "./Button";
import { IconButton } from "./IconButton";
import { CheckIcon, CopyIcon } from "./icons";

export function CopyButton({
  text,
  label,
  showLabel = false,
}: {
  text: string;
  label: string;
  showLabel?: boolean;
}) {
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 1500);
    return () => clearTimeout(timer);
  }, [copied]);

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  }

  const icon = copied ? (
    <CheckIcon size={13} className="text-ok" />
  ) : (
    <CopyIcon size={showLabel ? 13 : 14} />
  );

  return (
    <>
      {showLabel ? (
        <Button onClick={copy}>
          {icon}
          {copied ? "Copied" : label}
        </Button>
      ) : (
        <IconButton label={copied ? "Copied" : label} onClick={copy}>
          {icon}
        </IconButton>
      )}
      <span className="sr-only" aria-live="polite">
        {copied ? "Copied to clipboard" : ""}
      </span>
    </>
  );
}
