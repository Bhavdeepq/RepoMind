import { build } from "esbuild";
import { copyFile } from "node:fs/promises";

const langs = [
  "python",
  "javascript",
  "typescript",
  "markdown",
  "yaml",
  "css",
  "html",
  "sql",
  "go",
  "rust",
  "java",
  "shell",
];
const options = {
  bundle: true,
  minify: true,
  format: "iife",
  target: "es2022",
  loader: { ".ttf": "dataurl" },
};
await build({
  ...options,
  outfile: "public/editor/source.js",
  stdin: {
    resolveDir: process.cwd(),
    contents: [
      'import * as monaco from "monaco-editor/editor/editor.api";',
      ...langs.map(
        (l) =>
          'import "monaco-editor/languages/definitions/' + l + '/register";',
      ),
      'self.MonacoEnvironment={getWorker:()=>new Worker("/editor/worker.js")};',
      "window.repoEditor=monaco;",
    ].join("\n"),
  },
});
await build({
  ...options,
  entryPoints: ["node_modules/monaco-editor/esm/vs/editor/editor.worker.js"],
  outfile: "public/editor/worker.js",
});
await copyFile(
  "node_modules/monaco-editor/LICENSE",
  "public/editor/LICENSE.txt",
);
