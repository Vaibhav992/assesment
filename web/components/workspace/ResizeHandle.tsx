"use client";

import { useRef, type KeyboardEvent, type PointerEvent } from "react";

export function ResizeHandle({
  label,
  controls,
  value,
  min,
  max,
  invert = false,
  onChange,
}: {
  label: string;
  controls: string;
  value: number;
  min: number;
  max: number;
  invert?: boolean;
  onChange: (value: number) => void;
}) {
  const drag = useRef<{ x: number; value: number } | null>(null);
  const clamp = (next: number) =>
    Math.round(Math.min(max, Math.max(min, next)));

  function start(event: PointerEvent<HTMLDivElement>) {
    if (event.button !== 0) return;
    event.preventDefault();
    event.currentTarget.setPointerCapture(event.pointerId);
    drag.current = { x: event.clientX, value };
    document.body.style.cursor = "col-resize";
    document.body.style.userSelect = "none";
  }

  function move(event: PointerEvent<HTMLDivElement>) {
    if (!drag.current) return;
    const delta = event.clientX - drag.current.x;
    onChange(clamp(drag.current.value + (invert ? -delta : delta)));
  }

  function end() {
    drag.current = null;
    document.body.style.cursor = "";
    document.body.style.userSelect = "";
  }

  function keys(event: KeyboardEvent<HTMLDivElement>) {
    const step = event.shiftKey ? 48 : 16;
    const grow = invert ? "ArrowLeft" : "ArrowRight";
    const shrink = invert ? "ArrowRight" : "ArrowLeft";
    let next: number | null = null;
    if (event.key === grow) next = value + step;
    if (event.key === shrink) next = value - step;
    if (event.key === "Home") next = min;
    if (event.key === "End") next = max;
    if (next === null) return;
    event.preventDefault();
    onChange(clamp(next));
  }

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-controls={controls}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={max}
      tabIndex={0}
      onPointerDown={start}
      onPointerMove={move}
      onPointerUp={end}
      onPointerCancel={end}
      onKeyDown={keys}
      className="group relative z-10 w-px shrink-0 cursor-col-resize bg-line focus-visible:outline-none"
    >
      <span className="absolute inset-y-0 -left-1 -right-1" />
      <span className="absolute inset-y-0 -left-px w-[3px] bg-transparent transition-colors duration-150 ease-out group-hover:bg-accline group-focus-visible:bg-acc group-active:bg-acc" />
    </div>
  );
}
