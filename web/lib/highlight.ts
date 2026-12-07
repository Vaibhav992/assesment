import {
  createCssVariablesTheme,
  createHighlighterCore,
  type HighlighterCore,
  type ThemedToken,
} from "shiki/core";
import { createJavaScriptRegexEngine } from "shiki/engine/javascript";

const theme = createCssVariablesTheme({
  name: "codeatlas",
  variablePrefix: "--shiki-",
  fontStyle: false,
});

const grammars = {
  java: () => import("shiki/langs/java.mjs"),
  kotlin: () => import("shiki/langs/kotlin.mjs"),
  python: () => import("shiki/langs/python.mjs"),
  javascript: () => import("shiki/langs/javascript.mjs"),
  jsx: () => import("shiki/langs/jsx.mjs"),
  typescript: () => import("shiki/langs/typescript.mjs"),
  tsx: () => import("shiki/langs/tsx.mjs"),
  go: () => import("shiki/langs/go.mjs"),
  rust: () => import("shiki/langs/rust.mjs"),
  ruby: () => import("shiki/langs/ruby.mjs"),
  php: () => import("shiki/langs/php.mjs"),
  csharp: () => import("shiki/langs/csharp.mjs"),
  json: () => import("shiki/langs/json.mjs"),
  yaml: () => import("shiki/langs/yaml.mjs"),
  toml: () => import("shiki/langs/toml.mjs"),
  xml: () => import("shiki/langs/xml.mjs"),
  html: () => import("shiki/langs/html.mjs"),
  css: () => import("shiki/langs/css.mjs"),
  sql: () => import("shiki/langs/sql.mjs"),
  properties: () => import("shiki/langs/properties.mjs"),
  shellscript: () => import("shiki/langs/shellscript.mjs"),
  dockerfile: () => import("shiki/langs/dockerfile.mjs"),
  markdown: () => import("shiki/langs/markdown.mjs"),
};

type Grammar = keyof typeof grammars;

const aliases: Record<string, Grammar> = {
  java: "java",
  kt: "kotlin",
  kotlin: "kotlin",
  py: "python",
  python: "python",
  js: "javascript",
  mjs: "javascript",
  cjs: "javascript",
  javascript: "javascript",
  jsx: "jsx",
  ts: "typescript",
  typescript: "typescript",
  tsx: "tsx",
  go: "go",
  rs: "rust",
  rust: "rust",
  rb: "ruby",
  ruby: "ruby",
  php: "php",
  cs: "csharp",
  csharp: "csharp",
  json: "json",
  yml: "yaml",
  yaml: "yaml",
  toml: "toml",
  xml: "xml",
  html: "html",
  css: "css",
  sql: "sql",
  properties: "properties",
  sh: "shellscript",
  bash: "shellscript",
  shell: "shellscript",
  dockerfile: "dockerfile",
  md: "markdown",
  markdown: "markdown",
};

export function grammarFor(nameOrPath: string | undefined): Grammar | null {
  if (!nameOrPath) return null;
  const file = nameOrPath.split("/").pop()?.toLowerCase() ?? "";
  if (file === "dockerfile") return "dockerfile";
  const key = file.includes(".") ? file.split(".").pop() : file;
  return key ? (aliases[key] ?? null) : null;
}

let highlighter: Promise<HighlighterCore> | null = null;

export async function tokenize(
  code: string,
  grammar: Grammar,
): Promise<ThemedToken[][]> {
  highlighter ??= createHighlighterCore({
    themes: [theme],
    langs: [],
    engine: createJavaScriptRegexEngine(),
  });
  const instance = await highlighter;
  if (!instance.getLoadedLanguages().includes(grammar)) {
    await instance.loadLanguage(grammars[grammar]());
  }
  return instance.codeToTokensBase(code, { lang: grammar, theme: "codeatlas" });
}

export type { ThemedToken };
