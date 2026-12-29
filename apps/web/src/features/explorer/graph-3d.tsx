"use client";
import { useEffect, useRef, useState, useMemo } from "react";
import { Vector3, Euler } from "three";
import { motion } from "motion/react";
import {
  Download,
  Pause,
  Play,
  Plus,
  Minus,
  Scan,
  Move3d,
} from "lucide-react";
import type { GraphData } from "./repository-graph";
const tau = 2 * Math.PI;
const palette = [
  "#e04f26",
  "#2563eb",
  "#10b981",
  "#f59e0b",
  "#8b5cf6",
  "#06b6d4",
  "#f43f5e",
];
function clusters(data: GraphData) {
  const byName = new Map<string, GraphData["nodes"]>();
  for (const node of data.nodes) {
    const parts = node.path.split("/");
    parts.pop();
    const name =
      parts[0] &&
      ["apps", "packages", "services"].includes(parts[0]) &&
      parts[1]
        ? parts.slice(0, 2).join("/")
        : parts[0] || "Root";
    if (!byName.has(name)) byName.set(name, []);
    byName.get(name)!.push(node);
  }
  const entries = [...byName].sort((a, b) => b[1].length - a[1].length);
  if (entries.length > 8)
    entries.push(["Other folders", entries.splice(7).flatMap((e) => e[1])]);
  return entries.map(([name, nodes], i) => ({
    name,
    color: palette[i % palette.length],
    nodes,
    files: nodes.map((node, j) => {
      const y = 1 - (2 * (j + 0.5)) / nodes.length,
        a = j * 2.39996,
        r = Math.sqrt(1 - y * y);
      return {
        ...node,
        offset: new Vector3(Math.cos(a) * r, y, Math.sin(a) * r),
        point: new Vector3(),
        group: i,
      };
    }),
    center: new Vector3(),
    radius: 0,
  }));
}
export function Graph3D({
  data,
  current,
  onSelect,
}: {
  data: GraphData;
  current: string;
  onSelect: (id: string) => void;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const [playing, play] = useState(true);
  const [folder, focus] = useState("");
  const [hint, setHint] = useState("");
  const [tip, setTip] = useState<{ x: number; y: number; text: string } | null>(
    null,
  );
  const command = useRef((_: string) => {
    void _;
  });
  const groups = useMemo(() => clusters(data), [data]);
  const state = useRef({ playing, current, onSelect, folder });
  useEffect(() => {
    state.current = { playing, current, onSelect, folder };
  }, [playing, current, onSelect, folder]);
  useEffect(() => {
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => play(!media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const el = canvas.current!,
      ctx = el.getContext("2d");
    if (!ctx) return;

    const files = groups.flatMap((g) => g.files);
    const lookup = new Map(files.map((f) => [f.path, f]));
    const links = data.edges.flatMap((e) => {
      const a = lookup.get(e.source),
        b = lookup.get(e.target);
      return a && b ? [[a, b]] : [];
    });
    let w = 0,
      h = 0,
      zoom = 1,
      targetZoom = 1,
      yaw = 0,
      targetYaw = 0,
      tilt = 0,
      targetTilt = 0,
      t = 0,
      frame = 0,
      last = 0;
    let drag: { x: number; y: number; startX: number; startY: number } | null =
      null;
    let hover = "",
      hoverGroup = "",
      labels: { x: number; y: number; width: number; name: string }[] = [];
    const resize = new ResizeObserver(() => {
      w = el.clientWidth;
      h = el.clientHeight;
      const d = Math.min(devicePixelRatio, 2);
      el.width = w * d;
      el.height = h * d;
      ctx.setTransform(d, 0, 0, d, 0, 0);
    });
    resize.observe(el);
    const reset = () => {
      targetZoom = 1;
      targetYaw = 0;
      targetTilt = 0;
      focus("");
    };
    const scale = (factor: number) => {
      targetZoom = Math.max(0.55, Math.min(6, targetZoom * factor));
    };
    command.current = (cmd) => {
      if (cmd === "fit") reset();
      else scale(cmd === "in" ? 1.22 : 1 / 1.22);
    };
    const wheel = (e: WheelEvent) => {
      e.preventDefault();
      scale(Math.exp(-e.deltaY * 0.001));
    };
    const pick = (e: PointerEvent) => {
      const rect = el.getBoundingClientRect(),
        x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      const label = labels.find(
        (l) => Math.abs(l.x - x) < l.width / 2 && Math.abs(l.y - y) < 14,
      );
      let distance = 12;
      hover = "";
      hoverGroup = label?.name ?? "";
      if (!label) {
        for (const f of files) {
          if (
            state.current.folder &&
            groups[f.group].name !== state.current.folder
          )
            continue;
          const d = Math.hypot(f.point.x - x, f.point.y - y);
          if (d < distance) {
            hover = f.path;
            distance = d;
          }
        }
        if (!hover)
          hoverGroup =
            groups.find(
              (g) =>
                (!state.current.folder || state.current.folder === g.name) &&
                Math.hypot(g.center.x - x, g.center.y - y) < g.radius + 8,
            )?.name ?? "";
      }
      setHint(hover);
      if (hover) {
        const match = lookup.get(hover);
        setTip(
          match ? { x: match.point.x, y: match.point.y, text: hover } : null,
        );
      } else {
        setTip(null);
      }
      el.style.cursor = hover || hoverGroup ? "pointer" : "grab";
    };
    const leave = () => {
      hover = "";
      hoverGroup = "";
      setHint("");
      setTip(null);
    };
    el.onpointerdown = (e) => {
      el.setPointerCapture(e.pointerId);
      drag = {
        x: e.clientX,
        y: e.clientY,
        startX: e.clientX,
        startY: e.clientY,
      };
    };
    el.onpointermove = (e) => {
      if (!drag) return pick(e);
      leave();
      targetYaw += (e.clientX - drag.x) * 0.008;
      yaw = targetYaw;
      targetTilt = Math.max(
        -0.62,
        Math.min(0.62, targetTilt + (e.clientY - drag.y) * 0.006),
      );
      tilt = targetTilt;
      drag.x = e.clientX;
      drag.y = e.clientY;
    };
    el.onpointerup = (e) => {
      if (
        drag &&
        Math.hypot(drag.startX - e.clientX, drag.startY - e.clientY) < 5
      ) {
        pick(e);
        const file = lookup.get(hover);
        if (file) state.current.onSelect(file.id);
        else {
          focus(hoverGroup === state.current.folder ? "" : hoverGroup);
          targetZoom = 1;
          leave();
        }
      }
      drag = null;
    };
    el.onpointercancel = () => {
      drag = null;
      leave();
    };
    el.onpointerleave = leave;
    el.addEventListener("wheel", wheel, { passive: false });
    function disk(x: number, y: number, r: number, color: string) {
      ctx!.fillStyle = color;
      ctx!.beginPath();
      ctx!.arc(x, y, r, 0, tau);
      ctx!.fill();
    }
    function glow(
      x: number,
      y: number,
      r: number,
      color: string,
      isDark: boolean,
    ) {
      const gradient = ctx!.createRadialGradient(x, y, 0, x, y, r);
      gradient.addColorStop(0, color + (isDark ? "b0" : "30"));
      gradient.addColorStop(0.34, color + (isDark ? "35" : "10"));
      gradient.addColorStop(1, color + "00");
      ctx!.fillStyle = gradient;
      ctx!.fillRect(x - r, y - r, r * 2, r * 2);
    }
    let previousPath = state.current.current;
    const draw = (now: number) => {
      frame = requestAnimationFrame(draw);
      if (now - last < 30 || !w || !h) return;
      const isDark = !!el.closest(".surface.dark");
      const { playing, current, folder } = state.current;
      if (previousPath !== current) {
        previousPath = current;
        const next = lookup.get(current);
        if (next && folder && groups[next.group].name !== folder)
          focus(groups[next.group].name);
        if (next && !folder && targetZoom > 1.1) targetZoom = 1;
      }
      zoom += (targetZoom - zoom) * 0.16;
      yaw += (targetYaw - yaw) * 0.16;
      tilt += (targetTilt - tilt) * 0.16;
      if (playing && !drag && !hover && !hoverGroup)
        t += Math.min(0.05, (now - last) / 1000);
      last = now;
      ctx.clearRect(0, 0, w, h);
      const cx = w / 2,
        cy = h * 0.48,
        small = w < 550,
        unit = Math.min(w / 800, h / 610) * zoom;
      const active = hover || current;
      const match = lookup.get(active);
      const selected =
        match && (!folder || groups[match.group].name === folder)
          ? match
          : undefined;
      const angle = yaw + 0.16 * Math.sin(t * 0.23);
      const orbitX = w * 0.355 * zoom,
        orbitY = h * 0.345 * zoom;
      const visible = groups.filter((g) => !folder || g.name === folder);
      const rotation = new Euler(0.36 + tilt, yaw + t * 0.13, 0.22);
      groups.forEach((g, i) => {
        const a =
          angle + ((i - 1) * tau) / Math.max(1, groups.length - 1) - 0.36;
        const z = i ? Math.sin(a) : 0;
        g.center.set(
          cx + (i && !folder ? Math.cos(a) * orbitX : 0),
          cy + (i && !folder ? z * orbitY * (1 + tilt * 0.42) : 0),
          z,
        );
        g.radius =
          folder || groups.length === 1
            ? Math.min(w, h) * 0.32 * zoom
            : (i ? 24 + Math.min(36, Math.sqrt(g.files.length) * 6) : 92) *
              unit *
              (1 + z * 0.12);
        for (const f of g.files) {
          f.point.copy(f.offset).applyEuler(rotation);
          const scale = g.radius / (1 - f.point.z * 0.13);
          f.point.x = f.point.x * scale + g.center.x;
          f.point.y = f.point.y * scale + g.center.y;
        }
      });
      if (!folder && groups.length > 1) {
        ctx.strokeStyle = isDark ? "#729eff38" : "rgba(17, 19, 21, 0.2)";
        ctx.lineWidth = 1;
        ctx.setLineDash([2, 6]);
        ctx.beginPath();
        ctx.ellipse(cx, cy, orbitX, orbitY * (1 + tilt * 0.42), 0, 0, tau);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      for (const g of visible) {
        const { x, y } = g.center,
          r = g.radius;
        glow(x, y, r * 1.9, g.color, isDark);
        for (let k = 0; k < 3; k++) {
          ctx.strokeStyle =
            g.color + (isDark ? (k === 0 ? "70" : "40") : k === 0 ? "aa" : "55");
          ctx.lineWidth = 0.9;
          ctx.beginPath();
          ctx.ellipse(
            x,
            y,
            r * 1.08,
            r * (k === 0 ? 1 : 0.42),
            k * 1.97 + t * 0.08,
            0,
            tau,
          );
          ctx.stroke();
        }
      }
      const connected = new Set<string>();
      for (const [a, b] of links) {
        if (
          folder &&
          (groups[a.group].name !== folder || groups[b.group].name !== folder)
        )
          continue;
        const hot = a === selected || b === selected;
        if (hot) {
          connected.add(a.path);
          connected.add(b.path);
        }
        const p = a.point,
          q = b.point;
        ctx.strokeStyle = hot
          ? isDark
            ? "#b2efff"
            : "#e04f26"
          : selected
            ? isDark
              ? "#83adff15"
              : "rgba(17, 19, 21, 0.12)"
            : a.group === b.group
              ? isDark
                ? "#a5cbff45"
                : "rgba(17, 19, 21, 0.28)"
              : isDark
                ? "#78baff52"
                : "rgba(17, 19, 21, 0.35)";
        ctx.lineWidth = hot ? 1.65 : 0.85;
        ctx.beginPath();
        ctx.moveTo(p.x, p.y);
        const mx = (p.x + q.x) / 2 + (q.y - p.y) * 0.14,
          my = (p.y + q.y) / 2 - (q.x - p.x) * 0.14;
        ctx.quadraticCurveTo(mx, my, q.x, q.y);
        ctx.stroke();
        if (hot || (!selected && a.group !== b.group)) {
          const u = (t * 0.25 + a.offset.y + 2) % 1,
            v = 1 - u;
          disk(
            v * v * p.x + 2 * v * u * mx + u * u * q.x,
            v * v * p.y + 2 * v * u * my + u * u * q.y,
            hot ? 2.6 : 1.4,
            isDark ? "#dcf6ff" : "#e04f26",
          );
        }
      }
      labels = [];
      for (const g of visible) {
        const { x, y } = g.center;
        for (const f of g.files) {
          const p = f.point,
            hot = f === selected;
          const radius = hot ? 6 : (small ? 2.35 : 3.3) + p.z * 1.1;
          if (hot || g.name === hoverGroup || connected.has(f.path))
            glow(p.x, p.y, 16, g.color, isDark);
          if (hot) {
            const pulse = 8 + ((t * 14) % 14);
            ctx.strokeStyle = isDark
              ? `rgba(240, 100, 61, ${Math.max(0.1, 1 - (pulse - 8) / 14)})`
              : `rgba(224, 79, 38, ${Math.max(0.1, 1 - (pulse - 8) / 14)})`;
            ctx.lineWidth = 1.5;
            ctx.beginPath();
            ctx.arc(p.x, p.y, pulse, 0, tau);
            ctx.stroke();
          }
          disk(p.x, p.y, radius + 1, g.color + "80");
          disk(
            p.x,
            p.y,
            radius,
            hot
              ? isDark
                ? "white"
                : "#111315"
              : p.z > 0
                ? isDark
                  ? "#e5f6ff"
                  : "#111315"
                : g.color,
          );
        }
        const title = g.name + "  ·  " + g.files.length;
        ctx.font = "600 " + (small ? 11 : 12) + "px monospace";
        ctx.textAlign = "center";
        const width = ctx.measureText(title).width + 20;
        const lx = Math.max(width / 2 + 2, Math.min(w - width / 2 - 2, x)),
          ly = Math.min(h - 17, y + g.radius + 22);
        if (ly < 12 || x < 0 || x > w || y > h) continue;
        labels.push({ name: g.name, x: lx, y: ly, width });
        ctx.fillStyle = isDark ? "#14171cee" : "#ffffff";
        ctx.strokeStyle =
          g.name === hoverGroup
            ? isDark
              ? "#f0643d"
              : "#111315"
            : isDark
              ? g.color + "88"
              : g.color;
        ctx.beginPath();
        ctx.roundRect(lx - width / 2, ly - 13, width, 26, 3);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = isDark ? "#f2efe9" : "#111315";
        ctx.fillText(title, lx, ly + 4);
      }
      if (folder && visible.length) {
        const used = labels.slice();
        ctx.font = "12px monospace";
        for (const f of visible[0].files) {
          if (f === selected) continue;
          const name = f.path.split("/").pop()!,
            width = ctx.measureText(name).width + 14;
          const x = f.point.x + (f.point.x < cx ? -1 : 1) * (width / 2 + 8),
            y = f.point.y;
          if (
            x < width / 2 ||
            x > w - width / 2 ||
            y < 15 ||
            y > h - 15 ||
            used.some(
              (l) =>
                Math.abs(l.y - y) < 26 &&
                Math.abs(l.x - x) < (width + l.width) / 2 + 4,
            )
          )
            continue;
          used.push({ x, y, width, name });
          ctx.fillStyle = isDark ? "#14171ccc" : "#f5f3ee";
          ctx.beginPath();
          ctx.roundRect(x - width / 2, y - 10, width, 20, 3);
          ctx.fill();
          ctx.fillStyle = isDark ? "#f2efe9" : "#111315";
          ctx.fillText(name, x, y + 4);
        }
      }
      if (selected) {
        const name = selected.path.split("/").pop()!;
        ctx.font = "600 12px monospace";
        const width = ctx.measureText(name).width + 20;
        const x = Math.max(
            width / 2,
            Math.min(w - width / 2, selected.point.x),
          ),
          y = Math.max(15, selected.point.y - 26);
        ctx.fillStyle = isDark ? "#f0643d" : "#111315";
        ctx.beginPath();
        ctx.roundRect(x - width / 2, y - 13, width, 26, 3);
        ctx.fill();
        ctx.fillStyle = "#ffffff";
        ctx.fillText(name, x, y + 4);
      }
    };
    frame = requestAnimationFrame(draw);
    return () => {
      cancelAnimationFrame(frame);
      resize.disconnect();
      el.removeEventListener("wheel", wheel);
      el.onpointermove =
        el.onpointerup =
        el.onpointerdown =
        el.onpointerleave =
        el.onpointercancel =
          null;
    };
  }, [data, groups]);
  const options = folder
    ? groups.find((g) => g.name === folder)?.nodes
    : undefined;
  return (
    <div className="universe">
      <div className="orbit-top">
        <Move3d size={16} />
        {folder ? (
          <button onClick={() => command.current("fit")}>← All folders</button>
        ) : (
          "Drag to rotate · select a folder"
        )}
        {options && (
          <select
            aria-label="Folder files"
            value={options.find((n) => n.path === current)?.id ?? ""}
            onChange={(e) => onSelect(e.target.value)}
          >
            <option value="" disabled>
              {folder}
            </option>
            {options.map((n) => (
              <option key={n.id} value={n.id}>
                {n.path}
              </option>
            ))}
          </select>
        )}
      </div>
      <div className="universe-stage">
        <canvas ref={canvas} aria-label="3D repository graph" />
        {tip && (
          <motion.div
            className="universe-tip"
            initial={{ opacity: 0, scale: 0.94 }}
            animate={{ opacity: 1, scale: 1 }}
            style={{ left: tip.x, top: tip.y }}
          >
            {tip.text}
          </motion.div>
        )}
      </div>
      <div className="orbit-bottom">
        <span>{hint || current || "Each dot is a file"}</span>
        <div>
          {[
            {
              name: playing ? "Pause motion" : "Start motion",
              Icon: playing ? Pause : Play,
              action: () => play(!playing),
            },
            {
              name: "Zoom out",
              Icon: Minus,
              action: () => command.current("out"),
            },
            {
              name: "Zoom in",
              Icon: Plus,
              action: () => command.current("in"),
            },
            {
              name: "Fit all",
              Icon: Scan,
              action: () => command.current("fit"),
            },
            {
              name: "Export PNG",
              Icon: Download,
              action: () => {
                const url = canvas.current?.toDataURL("image/png");
                if (!url) return;
                const a = document.createElement("a");
                a.href = url;
                a.download = "repomind-3d-map.png";
                a.click();
              },
            },
          ].map(({ name, Icon, action }) => (
            <button key={name} title={name} aria-label={name} onClick={action}>
              <Icon size={16} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
