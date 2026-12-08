"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { api, ApiError } from "@/lib/api/client";
import type { Citation } from "@/lib/api/contract";
import type { Turn } from "./types";

let nextId = 0;

export function useThread(
  repoId: string,
  onCitations: (turn: Turn, citations: Citation[]) => void,
) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const [sessionId] = useState(() => crypto.randomUUID());
  const turnsRef = useRef(turns);
  const controller = useRef<AbortController | null>(null);
  const citationsHandler = useRef(onCitations);

  useEffect(() => {
    turnsRef.current = turns;
    citationsHandler.current = onCitations;
  });

  useEffect(() => () => controller.current?.abort(), []);

  const update = useCallback((id: string, change: (turn: Turn) => Turn) => {
    setTurns((all) =>
      all.map((turn) => (turn.id === id ? change(turn) : turn)),
    );
  }, []);

  const ask = useCallback(
    async (question: string, replaceId?: string) => {
      const text = question.trim();
      if (!text || controller.current) return;
      const history = turnsRef.current
        .filter((turn) => turn.status === "done" && turn.text)
        .slice(-4)
        .flatMap((turn) => [
          { role: "user" as const, content: turn.question },
          { role: "assistant" as const, content: turn.text },
        ]);
      const id = `t${++nextId}`;
      const turn: Turn = {
        id,
        question: text,
        askedAt: Date.now(),
        status: "streaming",
        sources: null,
        text: "",
        citations: null,
      };
      setTurns((all) => [...all.filter((item) => item.id !== replaceId), turn]);
      const abort = new AbortController();
      controller.current = abort;
      try {
        for await (const event of api.ask(
          { repoId, question: text, history, sessionId },
          abort.signal,
        )) {
          if (event.type === "sources") {
            update(id, (t) => ({ ...t, sources: event.sources }));
          } else if (event.type === "token") {
            update(id, (t) => ({ ...t, text: t.text + event.text }));
          } else if (event.type === "citations") {
            update(id, (t) => ({ ...t, citations: event.citations }));
            citationsHandler.current(
              { ...turn, citations: event.citations },
              event.citations,
            );
          } else if (event.type === "refused") {
            update(id, (t) => ({ ...t, status: "refused", refusal: event }));
          } else if (event.type === "error") {
            update(id, (t) => ({
              ...t,
              status: "error",
              error: { message: event.message, requestId: event.requestId },
            }));
          } else if (event.type === "done") {
            update(id, (t) => ({
              ...t,
              status: t.status === "streaming" ? "done" : t.status,
              usage: event,
            }));
          }
        }
        update(id, (t) =>
          t.status === "streaming" ? { ...t, status: "done" } : t,
        );
      } catch (error) {
        if (abort.signal.aborted) {
          update(id, (t) => ({ ...t, status: "stopped" }));
        } else {
          update(id, (t) => ({
            ...t,
            status: "error",
            error: {
              message:
                error instanceof ApiError
                  ? error.message
                  : "The answer stream broke off before it finished.",
              requestId: error instanceof ApiError ? error.requestId : null,
            },
          }));
        }
      } finally {
        if (controller.current === abort) controller.current = null;
      }
    },
    [repoId, sessionId, update],
  );

  const stop = useCallback(() => controller.current?.abort(), []);

  const retry = useCallback((turn: Turn) => ask(turn.question, turn.id), [ask]);

  const rate = useCallback(
    async (turn: Turn, score: 1 | -1) => {
      const traceId = turn.usage?.traceId;
      if (!traceId || turn.feedback) return;
      update(turn.id, (t) => ({
        ...t,
        feedback: score,
        feedbackFailed: false,
      }));
      try {
        await api.feedback(traceId, score);
      } catch {
        update(turn.id, (t) => ({
          ...t,
          feedback: undefined,
          feedbackFailed: true,
        }));
      }
    },
    [update],
  );

  const streaming = turns.some((turn) => turn.status === "streaming");

  return { turns, streaming, ask, stop, retry, rate };
}
