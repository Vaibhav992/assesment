"use client";

import { useMemo, useState, type ReactNode } from "react";
import type { Dependency, Endpoint, TreeNode } from "@/lib/api/contract";
import type { Target } from "./types";

type Open = (target: Target, group: Target[]) => void;

const LANGUAGES: Record<string, string> = {
  py: "Python",
  ts: "TypeScript",
  tsx: "TypeScript",
  js: "JavaScript",
  jsx: "JavaScript",
  mjs: "JavaScript",
  cjs: "JavaScript",
  java: "Java",
  kt: "Kotlin",
  go: "Go",
  rs: "Rust",
  rb: "Ruby",
  cs: "C#",
  php: "PHP",
  swift: "Swift",
  scala: "Scala",
  c: "C",
  h: "C",
  cpp: "C++",
  hpp: "C++",
  sql: "SQL",
  sh: "Shell",
  html: "HTML",
  css: "CSS",
  scss: "CSS",
  md: "Markdown",
  yml: "YAML",
  yaml: "YAML",
  json: "JSON",
  toml: "TOML",
  xml: "XML",
  txt: "Text",
  dockerfile: "Docker",
};

const SHADES = ["bg-fg", "bg-fg2", "bg-fg3", "bg-line2", "bg-line"];

const KEY_FILES: { role: string; pattern: RegExp; limit: number }[] = [
  { role: "Overview", pattern: /^readme(\.(md|rst|txt))?$/i, limit: 1 },
  {
    role: "Entry point",
    pattern:
      /^(main|app|server|manage|asgi|wsgi)\.(py|ts|js|mjs|go)$|^program\.cs$|application\.(java|kt)$/i,
    limit: 3,
  },
  {
    role: "Manifest",
    pattern:
      /^(package\.json|pyproject\.toml|requirements\.txt|pom\.xml|build\.gradle(\.kts)?|go\.mod|cargo\.toml|gemfile|composer\.json)$/i,
    limit: 2,
  },
  {
    role: "Container",
    pattern: /^(dockerfile|(docker-)?compose\.ya?ml)$/i,
    limit: 2,
  },
];

const ENDPOINT_PREVIEW = 8;
const DEPENDENCY_PREVIEW = 16;

const basename = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const depth = (path: string) => path.split("/").length;
const isTest = (path: string) => /(^|\/)(tests?|__tests__|spec)\//i.test(path);

function filesOf(node: TreeNode): TreeNode[] {
  if (node.kind === "file") return [node];
  return (node.children ?? []).flatMap(filesOf);
}

function languageMix(files: TreeNode[]) {
  const counts = new Map<string, number>();
  for (const file of files) {
    const name = file.name.toLowerCase();
    const extension = name.slice(name.lastIndexOf(".") + 1);
    const language = Object.hasOwn(LANGUAGES, extension)
      ? LANGUAGES[extension]
      : "Other";
    counts.set(language, (counts.get(language) ?? 0) + 1);
  }
  const named = [...counts]
    .filter(([language]) => language !== "Other")
    .sort((a, b) => b[1] - a[1])
    .slice(0, SHADES.length - 1);
  const rest = files.length - named.reduce((sum, [, count]) => sum + count, 0);
  const mix = rest > 0 ? [...named, ["Other", rest] as const] : named;
  return mix.map(([language, count], index) => ({
    language,
    count,
    share: Math.max(1, Math.round((count / files.length) * 100)),
    shade: SHADES[index],
  }));
}

function keyFiles(files: TreeNode[]): Target[] {
  return KEY_FILES.flatMap(({ role, pattern, limit }) =>
    files
      .filter((file) => pattern.test(file.name) && !isTest(file.path))
      .sort(
        (a, b) => depth(a.path) - depth(b.path) || a.path.localeCompare(b.path),
      )
      .slice(0, limit)
      .map((file) => ({
        key: `start:${file.path}`,
        path: file.path,
        label: role,
      })),
  );
}

function Section({
  title,
  count,
  children,
}: {
  title: string;
  count?: number;
  children: ReactNode;
}) {
  return (
    <section className="mt-8">
      <h2 className="flex items-baseline gap-2 text-ui font-semibold text-fg">
        {title}
        {count !== undefined && (
          <span className="font-mono text-meta font-normal text-fg3 tabular-nums">
            {count}
          </span>
        )}
      </h2>
      <div className="mt-2">{children}</div>
    </section>
  );
}

const rowClass =
  "w-full cursor-pointer items-baseline gap-3 rounded-md px-2 py-1 text-left transition-colors duration-150 ease-out hover:bg-raised";

function ShowAll({
  total,
  noun,
  onClick,
}: {
  total: number;
  noun: string;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      className="mt-1 ml-2 cursor-pointer text-control text-fg3 transition-colors duration-150 ease-out hover:text-fg"
    >
      Show all {total} {noun}
    </button>
  );
}

function Languages({ files }: { files: TreeNode[] }) {
  const mix = useMemo(() => languageMix(files), [files]);
  if (!mix.length) return null;
  return (
    <div className="mt-6">
      <div
        aria-hidden="true"
        className="flex h-1.5 gap-px overflow-hidden rounded-full"
      >
        {mix.map((item) => (
          <span
            key={item.language}
            className={item.shade}
            style={{ flexGrow: item.count }}
          />
        ))}
      </div>
      <ul
        aria-label="Languages by file count"
        className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-control text-fg2"
      >
        {mix.map((item) => (
          <li key={item.language} className="flex items-center gap-1.5">
            <span
              aria-hidden="true"
              className={`size-2 rounded-[2px] ${item.shade}`}
            />
            {item.language}
            <span className="font-mono text-meta text-fg3 tabular-nums">
              {item.share}%
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function StartHere({ files, onOpen }: { files: TreeNode[]; onOpen: Open }) {
  const targets = useMemo(() => keyFiles(files), [files]);
  if (!targets.length) return null;
  return (
    <Section title="Start reading here">
      <ul className="-mx-2">
        {targets.map((target) => (
          <li key={target.key}>
            <button
              type="button"
              onClick={() => onOpen(target, targets)}
              className={`grid grid-cols-[minmax(0,1fr)_auto] ${rowClass}`}
            >
              <span className="truncate font-mono text-ui text-fg">
                {target.path}
              </span>
              <span className="text-control text-fg3">{target.label}</span>
            </button>
          </li>
        ))}
      </ul>
    </Section>
  );
}

function ApiSurface({
  endpoints,
  onOpen,
}: {
  endpoints: Endpoint[];
  onOpen: Open;
}) {
  const [expanded, setExpanded] = useState(false);
  const targets = useMemo(
    () =>
      endpoints.map((endpoint, index) => ({
        key: `endpoint:${index}`,
        path: endpoint.file,
        range: [endpoint.line, endpoint.line] as [number, number],
        label: `${endpoint.method} ${endpoint.path}`,
        question: `What happens on ${endpoint.method} ${endpoint.path}?`,
      })),
    [endpoints],
  );
  const shown = expanded ? endpoints : endpoints.slice(0, ENDPOINT_PREVIEW);
  return (
    <Section title="API surface" count={endpoints.length}>
      {endpoints.length === 0 ? (
        <p className="text-control text-fg3">
          No HTTP routes found. Routes are extracted from Spring, FastAPI, Flask
          and Express code.
        </p>
      ) : (
        <>
          <ul className="-mx-2">
            {shown.map((endpoint, index) => (
              <li key={targets[index].key}>
                <button
                  type="button"
                  onClick={() => onOpen(targets[index], targets)}
                  className={`grid grid-cols-[3.75rem_minmax(0,1fr)_auto] ${rowClass}`}
                >
                  <span className="font-mono text-meta text-fg3">
                    {endpoint.method}
                  </span>
                  <span className="truncate font-mono text-ui text-fg">
                    {endpoint.path}
                  </span>
                  <span className="truncate font-mono text-meta text-fg3">
                    {endpoint.handler} · {basename(endpoint.file)}:
                    {endpoint.line}
                  </span>
                </button>
              </li>
            ))}
          </ul>
          {!expanded && endpoints.length > ENDPOINT_PREVIEW && (
            <ShowAll
              total={endpoints.length}
              noun="endpoints"
              onClick={() => setExpanded(true)}
            />
          )}
        </>
      )}
    </Section>
  );
}

function Dependencies({
  dependencies,
  onOpen,
}: {
  dependencies: Dependency[];
  onOpen: Open;
}) {
  const [expanded, setExpanded] = useState(false);
  if (!dependencies.length) return null;
  const shown = expanded
    ? dependencies
    : dependencies.slice(0, DEPENDENCY_PREVIEW);
  return (
    <Section title="Dependencies" count={dependencies.length}>
      <ul className="flex flex-wrap gap-1.5">
        {shown.map((dependency, index) => (
          <li key={`${dependency.file}:${dependency.name}:${index}`}>
            <button
              type="button"
              onClick={() =>
                onOpen(
                  {
                    key: `dependency:${index}`,
                    path: dependency.file,
                    label: dependency.name,
                    question: `How does the code use ${dependency.name}?`,
                  },
                  [],
                )
              }
              className="h-6 cursor-pointer rounded-full border border-line2 bg-pane px-2.5 font-mono text-meta text-fg2 transition-colors duration-150 ease-out hover:border-fg3 hover:text-fg"
            >
              {dependency.name}
              {dependency.version && (
                <span className="text-fg3"> {dependency.version}</span>
              )}
            </button>
          </li>
        ))}
      </ul>
      {!expanded && dependencies.length > DEPENDENCY_PREVIEW && (
        <ShowAll
          total={dependencies.length}
          noun="dependencies"
          onClick={() => setExpanded(true)}
        />
      )}
    </Section>
  );
}

export function Atlas({
  tree,
  endpoints,
  dependencies,
  onOpen,
}: {
  tree: TreeNode | null;
  endpoints: Endpoint[] | null;
  dependencies: Dependency[] | null;
  onOpen: Open;
}) {
  const files = useMemo(() => (tree ? filesOf(tree) : []), [tree]);
  return (
    <>
      <Languages files={files} />
      <StartHere files={files} onOpen={onOpen} />
      {endpoints && <ApiSurface endpoints={endpoints} onOpen={onOpen} />}
      {dependencies && (
        <Dependencies dependencies={dependencies} onOpen={onOpen} />
      )}
    </>
  );
}
