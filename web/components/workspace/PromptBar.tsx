"use client";

import { useEffect, useState, type RefObject } from "react";
import { Button } from "@/components/ui/Button";
import { Kbd } from "@/components/ui/Kbd";
import { ArrowRightIcon, StopIcon } from "@/components/ui/icons";

export function PromptBar({
  inputRef,
  repoName,
  disabledReason,
  streaming,
  starters,
  onAsk,
  onStop,
}: {
  inputRef: RefObject<HTMLTextAreaElement | null>;
  repoName: string | null;
  disabledReason: string | null;
  streaming: boolean;
  starters: string[];
  onAsk: (question: string) => void;
  onStop: () => void;
}) {
  const [value, setValue] = useState("");
  const disabled = disabledReason !== null;

  useEffect(() => {
    const element = inputRef.current;
    if (!element) return;
    element.style.height = "auto";
    element.style.height = `${Math.min(element.scrollHeight, 192)}px`;
  }, [value, inputRef]);

  function submit() {
    const question = value.trim();
    if (!question || streaming || disabled) return;
    onAsk(question);
    setValue("");
  }

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        submit();
      }}
      className="shrink-0 bg-bg px-6 pt-2 pb-4 max-[899px]:sticky max-[899px]:bottom-0 max-[599px]:px-3 max-[599px]:pb-3"
    >
      <div className="mx-auto max-w-[760px]">
        {starters.length > 0 && !value && !streaming && !disabled && (
          <div
            role="group"
            aria-label="Suggested questions"
            className="mb-2 flex gap-1.5 overflow-x-auto pb-0.5"
          >
            {starters.map((starter) => (
              <button
                key={starter}
                type="button"
                onClick={() => {
                  onAsk(starter);
                  inputRef.current?.focus();
                }}
                className="h-6 shrink-0 cursor-pointer rounded-full border border-line2 bg-pane px-2.5 text-control whitespace-nowrap text-fg2 transition-colors duration-150 ease-out hover:border-fg3 hover:text-fg"
              >
                {starter}
              </button>
            ))}
          </div>
        )}
        <div className="rounded-lg border border-line2 bg-pane transition-colors duration-150 ease-out focus-within:border-acc">
          <label htmlFor="prompt" className="sr-only">
            Ask a question about {repoName ?? "the repository"}
          </label>
          <textarea
            id="prompt"
            ref={inputRef}
            rows={1}
            value={value}
            disabled={disabled}
            onChange={(event) => setValue(event.target.value)}
            onKeyDown={(event) => {
              if (
                event.key === "Enter" &&
                !event.shiftKey &&
                !event.nativeEvent.isComposing
              ) {
                event.preventDefault();
                submit();
              }
              if (event.key === "Escape" && streaming) {
                event.preventDefault();
                onStop();
              }
            }}
            placeholder={
              disabledReason ??
              `Ask about ${repoName ?? "this repository"}: a flow, a class, an endpoint…`
            }
            className="block max-h-48 min-h-11 w-full resize-none bg-transparent px-3 pt-3 pb-1 text-prose text-fg outline-none focus-visible:outline-none disabled:cursor-not-allowed"
          />
          <div className="flex items-center justify-between gap-3 px-2 pb-2 pl-3">
            <p className="flex items-center gap-1 text-meta text-fg3 max-[599px]:hidden">
              <Kbd>Enter</Kbd> to ask
              <span aria-hidden="true" className="mx-1">
                ·
              </span>
              <Kbd>Shift</Kbd>
              <Kbd>Enter</Kbd> new line
            </p>
            <span className="max-[599px]:flex-1" />
            {streaming ? (
              <Button onClick={onStop}>
                <StopIcon />
                Stop
              </Button>
            ) : (
              <Button
                type="submit"
                variant="primary"
                disabled={!value.trim() || disabled}
              >
                Ask
                <ArrowRightIcon />
              </Button>
            )}
          </div>
        </div>
      </div>
    </form>
  );
}
