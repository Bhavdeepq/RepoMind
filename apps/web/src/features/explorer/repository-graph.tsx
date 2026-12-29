import { useEffect, useMemo, useRef, useState } from "react";
import { Download, Minus, Plus, Maximize2, RotateCcw } from "lucide-react";
import { Graph3D } from "./graph-3d";

type Point = { x: number; y: number };
export type GraphData = {
  nodes: { path: string; id: string }[];
  edges: { source: string; target: string }[];
  unresolved: number;
  standard: number;
  external: number;
  resolved: number;
  missing: { path: string; line: number }[];
};
const colors = [
  "#70c9ea",
  "#85aaff",
  "#c2a2ff",
  "#618dff",
  "#75d3ff",
  "#afc9ff",
];
const folder = (path: string) =>
  path.slice(0, Math.max(0, path.lastIndexOf("/"))) || ".";
const origin = { x: 0, y: 0 };

function layout(data: GraphData, compact: boolean) {
  const groups = new Map<string, string[]>();
  for (const { path } of data.nodes) {
    const key = folder(path);
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key)!.push(path);
  }
  const boxes = Array.from(groups, ([name, files], i) => {
    const cols = compact ? 1 : Math.ceil(Math.sqrt(files.length / 3));
    return {
      name,
      files,
      color: colors[i % colors.length],
      cols,
      w: cols * 156 + 32,
      h: compact ? 72 : 56 + Math.ceil(files.length / cols) * 38,
    };
  }).sort((a, b) => b.h - a.h);
  const limit = Math.sqrt(boxes.reduce((s, b) => s + b.w * b.h, 0) * 1.7);
  let x = 20,
    y = 20,
    height = 0,
    width = 0;
  const points = new Map<string, Point>();
  const blocks = boxes.map((b) => {
    if (x > 20 && x + b.w > limit) {
      y += height + 24;
      x = 20;
      height = 0;
    }
    const box = { ...b, x, y };
    if (compact) points.set(b.name, { x: x + b.w / 2, y: y + 50 });
    else
      b.files.forEach((file, i) =>
        points.set(file, {
          x: x + 22 + (i % b.cols) * 156,
          y: y + 55 + Math.floor(i / b.cols) * 38,
        }),
      );
    x += b.w + 24;
    width = Math.max(width, x);
    height = Math.max(height, b.h);
    return box;
  });
  const links = new Map<string, { a: string; b: string; count: number }>();
  for (const { source, target } of data.edges) {
    const a = compact ? folder(source) : source,
      b = compact ? folder(target) : target;
    if (compact && a === b) continue;
    const key = JSON.stringify([a, b]);
    const existing = links.get(key);
    if (existing) existing.count++;
    else links.set(key, { a, b, count: 1 });
  }
  return {
    blocks,
    points,
    links: Array.from(links.values()),
    width,
    height: y + height + 20,
  };
}

export function RepositoryGraph({
  start3D = false,
  data,
  current,
  onSelect,
  onOpen,
}: {
  start3D?: boolean;
  data: GraphData;
  current: string;
  onSelect: (id: string, line?: number) => void;
  onOpen: () => void;
}) {
  const [compact, toggle] = useState(false);
  const [threeD, setThreeD] = useState(start3D);
  const [offsets, move] = useState(new Map<string, Point>());
  const [camera, setCamera] = useState({ ...origin, z: 1 });
  const [filter, find] = useState("");
  const drag = useRef<{
    key?: string;
    start: Point;
    offset: Point;
    moved: boolean;
  } | null>(null);
  const svg = useRef<SVGSVGElement>(null);
  useEffect(() => {
    const canvas = svg.current!;
    const preventScroll = (event: WheelEvent) => event.preventDefault();
    canvas.addEventListener("wheel", preventScroll, { passive: false });
    return () => canvas.removeEventListener("wheel", preventScroll);
  }, []);
  const files = useMemo(() => layout(data, false), [data]);
  const map = useMemo(
    () => (compact ? layout(data, true) : files),
    [data, compact, files],
  );
  const ids = useMemo(
    () => new Map(data.nodes.map((n) => [n.path, n.id])),
    [data],
  );
  const selected = compact ? folder(current) : current;
  const point = (key: string) => offsets.get(key) ?? map.points.get(key)!;
  const connections = data.edges.filter(
    (e) => e.source === current || e.target === current,
  );
  const fit = () => setCamera({ ...origin, z: 1 });
  function switchMode(next: boolean) {
    toggle(next);
    move(new Map());
    fit();
  }
  function focus(path: string) {
    onSelect(ids.get(path)!);
    const p = point(compact ? folder(path) : path);
    const z = Math.max(camera.z, map.width / 650, 1.5);
    setCamera({ z, x: map.width / 2 - p.x * z, y: map.height / 2 - p.y * z });
  }
  function local(e: { clientX: number; clientY: number }) {
    const matrix = svg.current?.getScreenCTM?.();
    if (!matrix) return origin;
    return new DOMPoint(e.clientX, e.clientY).matrixTransform(matrix.inverse());
  }
  function zoom(
    factor: number,
    anchor = { x: map.width / 2, y: map.height / 2 },
  ) {
    setCamera((c) => {
      const z = Math.min(
        Math.max(12, map.width / 240),
        Math.max(0.25, c.z * factor),
      );
      return {
        z,
        x: anchor.x + ((c.x - anchor.x) * z) / c.z,
        y: anchor.y + ((c.y - anchor.y) * z) / c.z,
      };
    });
  }
  return (
    <div className={threeD ? "graph-content spatial" : "graph-content"}>
      <div className="graph-tools">
        <button aria-pressed={!threeD} onClick={() => setThreeD(false)}>
          2D map
        </button>
        <button aria-pressed={threeD} onClick={() => setThreeD(true)}>
          3D view
        </button>
        {!threeD && (
          <>
            <button aria-pressed={!compact} onClick={() => switchMode(false)}>
              Files ({data.nodes.length})
            </button>
            <button aria-pressed={compact} onClick={() => switchMode(true)}>
              Folders ({map.blocks.length})
            </button>
            <button aria-label="Zoom out" onClick={() => zoom(0.8)}>
              <Minus size={16} />
            </button>
            <output>{Math.round(camera.z * 100)}%</output>
            <button aria-label="Zoom in" onClick={() => zoom(1.25)}>
              <Plus size={16} />
            </button>
            <button onClick={fit}>
              <Maximize2 size={14} /> Fit
            </button>
            <button
              onClick={() => {
                move(new Map());
                fit();
              }}
            >
              <RotateCcw size={14} /> Reset
            </button>
          </>
        )}
      </div>
      <div className="graph-tools">
        <select
          aria-label="Graph file"
          value={current}
          onChange={(e) => focus(e.target.value)}
        >
          {data.nodes.map((n) => (
            <option key={n.id}>{n.path}</option>
          ))}
        </select>
        {!threeD && <button onClick={() => focus(current)}>Locate</button>}
        <button onClick={onOpen}>Open selected file</button>
        {!threeD && (
          <button
            onClick={() => {
              const el = svg.current;
              if (!el) return;
              const blob = new Blob([el.outerHTML], {
                type: "image/svg+xml;charset=utf-8",
              });
              const url = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = url;
              a.download = "repomind-graph.svg";
              a.click();
              URL.revokeObjectURL(url);
            }}
          >
            <Download size={14} /> Export SVG
          </button>
        )}
      </div>
      <small>
        {data.nodes.length} files · {data.edges.length} connections
      </small>
      <details className="import-gaps">
        <summary>{data.unresolved} unresolved import statements</summary>
        <p>
          {data.resolved} local · {data.standard} Python standard library ·{" "}
          {data.external} external
        </p>
        {data.unresolved > 100 && <p>Showing the first 100 locations.</p>}
        <div className="graph-list">
          {data.missing?.map(({ path, line }, index) => (
            <button
              key={index}
              onClick={() => {
                onSelect(ids.get(path)!, line);
                onOpen();
              }}
            >
              {path} · L{line}
            </button>
          ))}
        </div>
      </details>
      {threeD && <Graph3D data={data} current={current} onSelect={onSelect} />}
      <svg
        ref={svg}
        style={{ display: threeD ? "none" : undefined }}
        className="repo-map"
        viewBox={`0 0 ${map.width} ${map.height}`}
        aria-label="Repository import map"
        onWheel={(e) => zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, local(e))}
        onPointerDown={(e) => {
          if (e.button !== 0) return;
          const target =
            (e.target as Element).closest<SVGElement>("[data-node]") ??
            e.currentTarget;
          const key = target.dataset.node;
          target.setPointerCapture?.(e.pointerId);
          drag.current = {
            key,
            start: local(e),
            offset: key ? point(key) : camera,
            moved: false,
          };
        }}
        onPointerMove={(e) => {
          const d = drag.current;
          if (!d || !e.buttons) return;
          const p = local(e),
            dx = p.x - d.start.x,
            dy = p.y - d.start.y;
          if (!d.moved && Math.hypot(dx, dy) < 3) return;
          d.moved = true;
          if (d.key)
            move(
              new Map(offsets).set(d.key, {
                x: d.offset.x + dx / camera.z,
                y: d.offset.y + dy / camera.z,
              }),
            );
          else setCamera({ ...camera, x: d.offset.x + dx, y: d.offset.y + dy });
        }}
        onPointerCancel={() => (drag.current = null)}
        onPointerUp={() => {
          if (drag.current?.moved)
            requestAnimationFrame(() => {
              drag.current = null;
            });
          else drag.current = null;
        }}
      >
        <defs>
          {["#778698", "#639aff"].map((color, i) => (
            <marker
              key={color}
              id={"tip" + i}
              markerUnits="userSpaceOnUse"
              markerWidth="9"
              markerHeight="9"
              refX="8"
              refY="4"
              orient="auto"
            >
              <path d="M0 0L8 4L0 8Z" fill={color} />
            </marker>
          ))}
        </defs>
        <g transform={`translate(${camera.x} ${camera.y}) scale(${camera.z})`}>
          {!compact &&
            map.blocks.map((b) => (
              <g key={b.name}>
                <rect
                  x={b.x}
                  y={b.y}
                  width={b.w}
                  height={b.h}
                  rx="10"
                  stroke={b.color}
                  strokeOpacity=".45"
                  fill={b.color}
                  fillOpacity=".055"
                />
                <text x={b.x + 14} y={b.y + 23} fill={b.color}>
                  <title>{b.name}</title>
                  {b.name.length > (b.w - 40) / 7
                    ? "…" + b.name.slice(-Math.floor((b.w - 45) / 7))
                    : b.name}
                </text>
              </g>
            ))}
          {map.links.map(({ a, b, count }) => {
            const from = point(a),
              to = point(b),
              active = a === selected || b === selected;
            const angle = Math.atan2(to.y - from.y, to.x - from.x);
            const path =
              a === b
                ? `M${from.x} ${from.y}c-35 -40 35 -40 6 -6`
                : `M${from.x} ${from.y}L${to.x - 9 * Math.cos(angle)} ${to.y - 9 * Math.sin(angle)}`;
            return (
              <path
                key={JSON.stringify([a, b])}
                d={path}
                className={active ? "edge-hot" : undefined}
                stroke={active ? "#e04f26" : "#778698"}
                opacity={active ? 1 : 0.38}
                strokeWidth={active ? 2.5 : 1.4}
                fill="none"
                markerEnd={active ? "url(#tip1)" : "url(#tip0)"}
              >
                <title>
                  {a} → {b} ({count})
                </title>
              </path>
            );
          })}
          {map.blocks.map((b) =>
            (compact ? [b.name] : b.files).map((key) => {
              const p = point(key),
                active = key === selected;
              const label = key.split("/").pop()!;
              const activate = () => {
                if (compact) {
                  onSelect(ids.get(b.files[0])!);
                  switchMode(false);
                  const box = files.blocks.find((group) => group.name === key)!;
                  const z = Math.max(
                    1,
                    Math.min(
                      files.width / (box.w + 64),
                      files.height / (box.h + 64),
                    ),
                  );
                  setCamera({
                    z,
                    x: files.width / 2 - (box.x + box.w / 2) * z,
                    y: files.height / 2 - (box.y + box.h / 2) * z,
                  });
                } else onSelect(ids.get(key)!);
              };
              return (
                <g
                  key={key}
                  data-node={key}
                  role="button"
                  tabIndex={0}
                  aria-label={"Select " + key}
                  aria-pressed={active}
                  transform={`translate(${p.x} ${p.y})`}
                  onClick={() => {
                    if (!drag.current?.moved) activate();
                  }}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      e.preventDefault();
                      activate();
                    }
                  }}
                >
                  <title>{key}</title>
                  {compact && (
                    <rect
                      x="-88"
                      y="-48"
                      width="176"
                      height="36"
                      rx="7"
                      fill="#20262e"
                      stroke={active ? "#639aff" : b.color}
                    />
                  )}
                  <circle
                    r="7"
                    fill={active ? "#639aff" : b.color}
                    stroke="#11151c"
                    strokeWidth="2"
                  />
                  <text
                    x={compact ? 0 : 12}
                    y={compact ? -26 : 4}
                    textAnchor={compact ? "middle" : "start"}
                    fill={active ? "#c9e3ff" : "#f0f3fa"}
                  >
                    {label.length > 18
                      ? label.slice(0, 10) + "…" + label.slice(-7)
                      : label}
                    {compact ? " · " + b.files.length : ""}
                  </text>
                </g>
              );
            }),
          )}
        </g>
      </svg>
      <div className="graph-tools">
        <strong>
          {connections.length} connections for {current.split("/").pop()}
        </strong>
        <input
          type="search"
          aria-label="Filter connected files"
          placeholder="Filter connected files"
          value={filter}
          onChange={(e) => find(e.target.value)}
        />
      </div>
      <div className="graph-list">
        {connections.map((e) => {
          const outgoing = e.source === current,
            path = outgoing ? e.target : e.source;
          return (
            path.toLowerCase().includes(filter.toLowerCase()) && (
              <button key={JSON.stringify(e)} onClick={() => focus(path)}>
                <span>{outgoing ? "Imports →" : "Imported by ←"}</span>
                {path}
              </button>
            )
          );
        })}
      </div>
    </div>
  );
}
