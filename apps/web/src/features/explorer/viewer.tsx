"use client";
import { useEffect, useRef, useState } from "react";
import Script from "next/script";
import { preinit } from "react-dom";
import type { editor } from "monaco-editor";

declare global {
  interface Window {
    repoEditor?: typeof import("monaco-editor");
  }
}

export function Viewer({
  source,
  language,
  line,
  path,
  dark = false,
}: {
  source: string;
  language: string;
  line: number;
  path: string;
  dark?: boolean;
}) {
  preinit("/editor/source.css", { as: "style" });
  const host = useRef<HTMLDivElement>(null);
  const [loaded, ready] = useState(false);
  const instance = useRef<editor.IStandaloneCodeEditor | null>(null);
  useEffect(() => {
    const api = window.repoEditor;
    if (!loaded || !host.current || !api) return;
    const id =
      language === "JSX"
        ? "javascript"
        : language === "TSX"
          ? "typescript"
          : language.toLowerCase();
    api.editor.defineTheme("repo-light", {
      base: "vs",
      inherit: true,
      rules: [],
      colors: {
        "editor.background": "#ffffff",
        "editor.lineHighlightBackground": "#f5f3ee",
        "editorLineNumber.activeForeground": "#e04f26",
        "editorLineNumber.foreground": "#8c939e",
      },
    });
    api.editor.defineTheme("repo-dark", {
      base: "vs-dark",
      inherit: true,
      rules: [],
      colors: {
        "editor.background": "#131518",
        "editor.lineHighlightBackground": "#1e2229",
        "editorLineNumber.activeForeground": "#f0643d",
      },
    });
    const pane = api.editor.create(host.current, {
      value: source,
      language: id,
      theme: dark ? "repo-dark" : "repo-light",
      readOnly: true,
      domReadOnly: true,
      ariaLabel: path,
      links: false,
      automaticLayout: true,
      minimap: { enabled: false },
      fontSize: 13,
      lineHeight: 22,
      fontFamily: "var(--font-mono), Consolas, monospace",
      scrollBeyondLastLine: false,
      renderLineHighlight: "all",
      padding: { top: 12 },
      contextmenu: false,
    });
    instance.current = pane;
    return () => {
      const model = pane.getModel();
      pane.dispose();
      model?.dispose();
      instance.current = null;
    };
  }, [loaded, source, language, path, dark]);

  useEffect(() => {
    if (!loaded || !window.repoEditor) return;
    window.repoEditor.editor.setTheme(dark ? "repo-dark" : "repo-light");
  }, [dark, loaded]);

  useEffect(() => {
    instance.current?.setPosition({ lineNumber: line, column: 1 });
    instance.current?.revealLineInCenter(line);
  }, [line, loaded, source, path]);

  return (
    <>
      <Script src="/editor/source.js" onReady={() => ready(true)} />
      <div ref={host} className="editor-host" hidden={!loaded} />
      {!loaded && <pre className="fallback">{source}</pre>}
    </>
  );
}
