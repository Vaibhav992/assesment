import { defineConfig } from "eslint/config";

export default defineConfig([
  {
    ignores: [".next/", "node_modules/", "out/", "dist/"],
  },
  {
    files: ["**/*.{js,jsx,ts,tsx,mjs}"],
    rules: {
      "no-unused-vars": "warn",
    },
  },
]);
