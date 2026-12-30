"use client";

import { useEffect, useState } from "react";
import { AnimatePresence, motion } from "motion/react";
import {
  Command,
  Compass,
  FileCode2,
  FolderCode,
  MessageSquare,
  Moon,
  Search,
  Sun,
  X,
} from "lucide-react";
import { useTheme } from "@/lib/theme";

type FileItem = { id: string; path: string };

export function CommandPalette() {
  const [open, setOpen] = useState(false);
  const [shortcuts, setShortcuts] = useState(false);
  const [query, setQuery] = useState("");
  const [jobId, setJobId] = useState("");
  const [files, setFiles] = useState<FileItem[]>([]);
  const [workspacePath, setWorkspacePath] = useState("/explore");
  const { dark, toggle } = useTheme();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement | null)?.tagName;
      const typing =
        tag === "INPUT" ||
        tag === "TEXTAREA" ||
        tag === "SELECT" ||
        (e.target as HTMLElement | null)?.isContentEditable;
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShortcuts(false);
        setOpen((v) => !v);
      } else if (e.key === "?" && !typing) {
        e.preventDefault();
        setOpen(false);
        setShortcuts((v) => !v);
      } else if (e.key === "Escape") {
        setOpen(false);
        setShortcuts(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  useEffect(() => {
    if (!open) return;
    let active = true;
    (async () => {
      try {
        const me = await fetch("/api/v1/me");
        const scopeRoot = me.ok ? "/api/v1/workspace/indexes" : "/api/v1/public/indexes";
        if (active) setWorkspacePath(me.ok ? "/workspace" : "/explore");
        const res = await fetch(scopeRoot);
        if (!res.ok) return;
        const jobs = (await res.json()) as { id: string; state: string }[];
        const ready = jobs.find((j) => j.state === "ready");
        if (!ready || !active) {
          if (active) setFiles([]);
          return;
        }
        setJobId(ready.id);
        const fres = await fetch(`${scopeRoot}/${ready.id}/files`);
        if (!fres.ok || !active) return;
        const list = (await fres.json()) as FileItem[];
        if (active) setFiles(list);
      } catch {
        // ignore offline/test environments
      }
    })();
    return () => {
      active = false;
    };
  }, [open]);

  const q = query.trim().toLowerCase();

  const navItems = [
    {
      id: "home",
      label: "3D Repository Map",
      hint: "/",
      icon: Compass,
      action: () => window.location.assign("/"),
    },
    {
      id: "ask",
      label: "Ask a Question (AI Chat)",
      hint: "/ask",
      icon: MessageSquare,
      action: () =>
        window.location.assign(jobId ? `/ask?project=${jobId}` : "/ask"),
    },
    {
      id: "explore",
      label: "Browse Files & Code Explorer",
      hint: workspacePath,
      icon: FolderCode,
      action: () =>
        window.location.assign(
          jobId ? `${workspacePath}?project=${jobId}` : workspacePath,
        ),
    },
    {
      id: "theme",
      label: dark ? "Switch to Light Theme" : "Switch to Dark Theme",
      hint: "Theme",
      icon: dark ? Sun : Moon,
      action: () => toggle(),
    },
  ].filter(
    (item) =>
      !q ||
      item.label.toLowerCase().includes(q) ||
      item.hint.toLowerCase().includes(q),
  );

  const fileMatches = q
    ? files
        .filter((f) => f.path.toLowerCase().includes(q))
        .slice(0, 6)
        .map((f) => ({
          id: `file-${f.id}`,
          label: f.path,
          hint: "File",
          icon: FileCode2,
          action: () =>
            window.location.assign(
              `${workspacePath}?project=${encodeURIComponent(jobId)}&file=${encodeURIComponent(f.id)}`,
            ),
        }))
    : [];

  const items = [...navItems, ...fileMatches];

  return (
    <AnimatePresence>
      {open && (
        <motion.div
          className={dark ? "cmd-backdrop dark" : "cmd-backdrop"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={() => setOpen(false)}
        >
          <motion.div
            role="dialog"
            aria-label="Command palette"
            className="cmd-panel"
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 520, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-head">
              <Search size={16} />
              <input
                autoFocus
                placeholder="Jump to page, file, or toggle theme…"
                value={query}
                onChange={(e) => setQuery(e.target.value)}
              />
              <button
                type="button"
                aria-label="Close palette"
                className="cmd-close"
                onClick={() => setOpen(false)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="cmd-list">
              {items.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  className="cmd-item"
                  onClick={() => {
                    item.action();
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  <item.icon size={15} />
                  <span>{item.label}</span>
                  <kbd>{item.hint}</kbd>
                </button>
              ))}
              {items.length === 0 && (
                <p className="cmd-empty">No matching pages or files</p>
              )}
            </div>
            <div className="cmd-foot">
              <span className="inline-flex items-center gap-1">
                <Command size={11} /> Ctrl+K / ⌘K
              </span>
              <span>? Shortcuts · ESC Close</span>
            </div>
          </motion.div>
        </motion.div>
      )}
      {shortcuts && (
        <motion.div
          className={dark ? "cmd-backdrop dark" : "cmd-backdrop"}
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          transition={{ duration: 0.15 }}
          onClick={() => setShortcuts(false)}
        >
          <motion.div
            role="dialog"
            aria-label="Keyboard shortcuts"
            className="cmd-panel"
            initial={{ opacity: 0, y: -12, scale: 0.97 }}
            animate={{ opacity: 1, y: 0, scale: 1 }}
            exit={{ opacity: 0, y: -8, scale: 0.97 }}
            transition={{ type: "spring", stiffness: 520, damping: 34 }}
            onClick={(e) => e.stopPropagation()}
          >
            <div className="cmd-head">
              <Command size={16} />
              <span style={{ fontWeight: 700, color: "var(--fg)", flex: 1 }}>
                Keyboard Shortcuts
              </span>
              <button
                type="button"
                aria-label="Close shortcuts"
                className="cmd-close"
                onClick={() => setShortcuts(false)}
              >
                <X size={15} />
              </button>
            </div>
            <div className="cmd-list">
              {[
                ["Open Command Palette / Search Files", "Ctrl+K / ⌘K"],
                ["Toggle Keyboard Shortcuts", "?"],
                ["Send Chat Message (/ask)", "Enter"],
                ["Rotate / Pan 3D & 2D Graph", "Drag"],
                ["Zoom 3D & 2D Graph", "Scroll"],
                ["Close Modal / Palette", "Esc"],
              ].map(([label, keys]) => (
                <div key={label} className="cmd-item">
                  <span>{label}</span>
                  <kbd>{keys}</kbd>
                </div>
              ))}
            </div>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
