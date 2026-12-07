interface MdNode {
  type: string;
  value?: string;
  url?: string;
  children?: MdNode[];
}

const marker = /\[(S\d+)\]/g;

export const citationHref = (id: string) => `#cite-${id}`;

export function citationIdFrom(href: string | undefined): string | null {
  return href?.startsWith("#cite-") ? href.slice(6) : null;
}

function split(value: string): MdNode[] {
  const out: MdNode[] = [];
  let last = 0;
  for (const match of value.matchAll(marker)) {
    const index = match.index ?? 0;
    if (index > last)
      out.push({ type: "text", value: value.slice(last, index) });
    out.push({
      type: "link",
      url: citationHref(match[1]),
      children: [{ type: "text", value: match[1] }],
    });
    last = index + match[0].length;
  }
  if (last < value.length) out.push({ type: "text", value: value.slice(last) });
  return out;
}

function walk(node: MdNode) {
  if (!node.children || node.type === "link" || node.type === "linkReference") {
    return;
  }
  node.children = node.children.flatMap((child) => {
    if (child.type === "text") return split(child.value ?? "");
    walk(child);
    return [child];
  });
}

export function remarkCitations() {
  return (tree: unknown) => walk(tree as MdNode);
}
