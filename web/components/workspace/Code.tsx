"use client";

import { useEffect, useState } from "react";
import type { ThemedToken } from "@/lib/highlight";

export function useTokens(
  code: string,
  path: string | undefined,
  enabled = true,
): ThemedToken[][] | null {
  const key = `${path ?? ""}\u0000${code}`;
  const [result, setResult] = useState<{
    key: string;
    tokens: ThemedToken[][];
  } | null>(null);

  useEffect(() => {
    if (!enabled || !code) return;
    let live = true;
    import("@/lib/highlight")
      .then(async ({ grammarFor, tokenize }) => {
        const grammar = grammarFor(path);
        if (!grammar) return;
        const tokens = await tokenize(code, grammar);
        if (live) setResult({ key, tokens });
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [code, path, key, enabled]);

  return result?.key === key ? result.tokens : null;
}

export function TokenLine({
  tokens,
  fallback,
}: {
  tokens: ThemedToken[] | undefined;
  fallback: string;
}) {
  if (!tokens) return <>{fallback || " "}</>;
  if (tokens.length === 0) return <> </>;
  return (
    <>
      {tokens.map((token, index) => (
        <span
          key={index}
          style={{
            color: token.content.trimStart().startsWith("@")
              ? "var(--syn-ann)"
              : token.color,
          }}
        >
          {token.content}
        </span>
      ))}
    </>
  );
}
