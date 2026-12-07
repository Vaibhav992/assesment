import type { AskEvent } from "./contract";

const boundary = /\r?\n\r?\n/;

function parseBlock(block: string): AskEvent | null {
  let name = "";
  const data: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    const colon = line.indexOf(":");
    const field = colon === -1 ? line : line.slice(0, colon);
    let value = colon === -1 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (field === "event") name = value;
    if (field === "data") data.push(value);
  }
  if (data.length === 0) return null;
  try {
    const parsed = JSON.parse(data.join("\n"));
    if (!parsed || typeof parsed !== "object") return null;
    if (!parsed.type && name) parsed.type = name;
    return typeof parsed.type === "string" ? (parsed as AskEvent) : null;
  } catch {
    return null;
  }
}

export function createSseParser() {
  let buffer = "";
  return function push(chunk: string): AskEvent[] {
    buffer += chunk;
    const events: AskEvent[] = [];
    let match = boundary.exec(buffer);
    while (match) {
      const event = parseBlock(buffer.slice(0, match.index));
      buffer = buffer.slice(match.index + match[0].length);
      if (event) events.push(event);
      match = boundary.exec(buffer);
    }
    return events;
  };
}

export async function* readEvents(
  body: ReadableStream<Uint8Array>,
): AsyncGenerator<AskEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  const push = createSseParser();
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      yield* push(decoder.decode(value, { stream: true }));
    }
    yield* push(`${decoder.decode()}\n\n`);
  } finally {
    reader.releaseLock();
  }
}
