import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: [".next/", "node_modules/", "out/", "dist/", "next-env.d.ts"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
);
