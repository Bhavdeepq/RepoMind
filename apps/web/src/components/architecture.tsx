import { useEffect, useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Pause, Play } from "lucide-react";
import { read } from "@/lib/api";
import type { GraphData } from "@/features/explorer/repository-graph";

type Job = { id: string; state: string; repository: string };
const example = [
  "Interface",
  "Search",
  "Data",
  "Tests",
  "Server",
  "Tools",
  "Docs",
  "Setup",
  "Styles",
].map((name, i) => ({
  name,
  count: [12, 18, 8, 11, 22, 7, 4, 5, 9][i],
  links: [(i + 1) % 9, 4].filter((j) => j !== i),
}));
function summarize(data: GraphData) {
  const dir = (path: string) =>
    path.slice(0, path.lastIndexOf("/") + 1) || "Root";
  const counts = new Map<string, number>();
  for (const { path } of data.nodes)
    counts.set(dir(path), (counts.get(dir(path)) ?? 0) + 1);
  const groups = [...counts].sort((a, b) => b[1] - a[1]).slice(0, 16);
  const index = new Map(groups.map(([name], i) => [name, i]));
  const links = groups.map(() => new Set<number>());
  for (const edge of data.edges) {
    const a = index.get(dir(edge.source)),
      b = index.get(dir(edge.target));
    if (a !== undefined && b !== undefined && a !== b) links[a].add(b);
  }
  return groups.map(([key, count], i) => ({
    name: key.split("/").filter(Boolean).pop()!,
    count,
    links: [...links[i]],
  }));
}

export function Architecture({ enabled }: { enabled: boolean }) {
  const jobs = useQuery({
    queryKey: ["home-projects"],
    queryFn: () => read<Job[]>("/public/indexes"),
    enabled,
  });
  const job = jobs.data?.find((j) => j.state === "ready");
  const graph = useQuery({
    queryKey: ["graph", "/public/indexes", job?.id],
    queryFn: () => read<GraphData>("/public/indexes/" + job!.id + "/graph"),
    enabled: !!job,
  });
  const canvas = useRef<HTMLCanvasElement>(null);
  const elapsed = useRef(0);
  const [paused, pause] = useState<boolean | null>(null);
  const [reduced, reduce] = useState(false);
  const stopped = paused ?? reduced;
  useEffect(() => {
    if (!window.matchMedia) return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => reduce(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  useEffect(() => {
    const el = canvas.current!;
    if (typeof CanvasRenderingContext2D === "undefined") return;
    const ctx = el.getContext("2d");
    if (!ctx) return;
    ctx.setTransform(2, 0, 0, 2, 0, 0);
    const groups = graph.data ? summarize(graph.data) : example;
    const cols = Math.ceil(Math.sqrt(groups.length)),
      spacing = 310 / cols;
    const slots = groups
      .map((_, i) => ({
        x: ((i % cols) - (cols - 1) / 2) * spacing,
        y: (Math.floor(i / cols) - (cols - 1) / 2) * spacing,
      }))
      .sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
    const peaks = groups.map((g, i) => ({
      ...slots[i],
      z: 24 + 95 * Math.sqrt(g.count / groups[0].count),
    }));
    let frame = 0,
      last = -100;
    function draw(ms: number) {
      if (!stopped) frame = requestAnimationFrame(draw);
      if (ms - last < 33 || !ctx) return;
      if (last >= 0) elapsed.current += Math.min(ms - last, 64);
      last = ms;
      const t = elapsed.current / 1000,
        angle = 0.73 + 0.24 * Math.sin(t * 0.32),
        c = Math.cos(angle),
        s = Math.sin(angle);
      const project = (x: number, y: number, z: number) => [
        300 + 1.16 * (c * x - s * y),
        285 + 0.57 * (s * x + c * y) - z,
      ];
      const polygon = (
        points: number[][],
        fill: string | CanvasGradient,
        stroke: string,
      ) => {
        ctx.beginPath();
        points.forEach(([x, y], i) =>
          i ? ctx.lineTo(x, y) : ctx.moveTo(x, y),
        );
        ctx.closePath();
        ctx.fillStyle = fill;
        ctx.fill();
        ctx.strokeStyle = stroke;
        ctx.stroke();
      };
      const block = (
        x: number,
        y: number,
        z: number,
        w: number,
        h: number,
        bright: boolean,
      ) => {
        const corners = [
          [-w, -w],
          [w, -w],
          [w, w],
          [-w, w],
        ];
        const face = (v: number) =>
          corners.map(([a, b]) => project(x + a, y + b, v));
        const top = face(z + h),
          bottom = face(z);
        for (const i of [1, 2]) {
          const gradient = ctx.createLinearGradient(
            0,
            top[2][1] - w * 0.6,
            0,
            bottom[2][1],
          );
          gradient.addColorStop(
            0,
            bright
              ? i === 1
                ? "#3779ff"
                : "#2751c8"
              : i === 1
                ? "#203f83"
                : "#16295c",
          );
          gradient.addColorStop(1, "#0b1635");
          polygon(
            [top[i], top[i + 1], bottom[i + 1], bottom[i]],
            gradient,
            "#638aff80",
          );
        }
        polygon(
          top,
          bright ? "#80baff" : "#274883",
          bright ? "#d3edff" : "#629cff",
        );
      };
      ctx.clearRect(0, 0, 600, 490);
      block(0, 0, -19, 166, 14, false);
      const sorted = peaks
        .map((p, i) => ({ ...p, i }))
        .sort((a, b) => (a.x - b.x) * s + (a.y - b.y) * c);
      for (const { x, y, z, i } of sorted) {
        block(x, y, -4, spacing * 0.46, 7, false);
        const n = groups[i].count > 1 ? 3 : 1,
          step = (spacing * 0.77) / n;
        for (let j = 0; j < n * n; j++) {
          const col = j % n,
            row = Math.floor(j / n);
          const h =
            z *
            (1 -
              (0.68 *
                Math.hypot(col - Math.floor(n / 2), row - Math.floor(n / 2))) /
                n) *
            (0.56 + 0.43 * Math.cos(j * 9 + i) ** 2);
          const tower = col === Math.floor(n / 2) && row === Math.floor(n / 2);
          block(
            x + (col - Math.floor(n / 2)) * step,
            y + (row - Math.floor(n / 2)) * step,
            4,
            step * 0.42,
            tower ? z : h,
            tower || j % 5 === 1,
          );
        }
      }
      groups.forEach((g, i) =>
        g.links.forEach((j) => {
          const a = peaks[i],
            b = peaks[j];
          const [x, y] = project(a.x, a.y, a.z + 5),
            [u, v] = project(b.x, b.y, b.z + 5);
          const mx = (x + u) / 2,
            my = Math.min(y, v) - 65 - Math.abs(x - u) * 0.18;
          ctx.beginPath();
          ctx.moveTo(x, y);
          ctx.quadraticCurveTo(mx, my, u, v);
          ctx.strokeStyle = "#89cbff99";
          ctx.lineWidth = 1.25;
          ctx.stroke();
          const k = (t * 0.28 + i * 0.39 + j * 0.23) % 1;
          ctx.shadowBlur = 10;
          ctx.shadowColor = "#60cfff";
          ctx.fillStyle = "#e2fcff";
          ctx.beginPath();
          ctx.arc(
            (1 - k) ** 2 * x + 2 * k * (1 - k) * mx + k * k * u,
            (1 - k) ** 2 * y + 2 * k * (1 - k) * my + k * k * v,
            2.4,
            0,
            Math.PI * 2,
          );
          ctx.fill();
          ctx.shadowBlur = 0;
        }),
      );
      const labels: number[][] = [];
      for (const [i, p] of peaks.entries()) {
        const [x, y] = project(p.x, p.y, p.z + 5);
        if (
          labels.length === 3 ||
          y < 55 ||
          labels.some(([u, v]) => Math.abs(u - x) < 125 && Math.abs(v - y) < 40)
        )
          continue;
        labels.push([x, y]);
        const name = groups[i].name.slice(0, 15);
        ctx.font = "600 14px Arial";
        ctx.textAlign = "center";
        const w = ctx.measureText(name).width + 24;
        ctx.strokeStyle = "#87afff";
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y - 24);
        ctx.stroke();
        ctx.fillStyle = "#0c1938";
        ctx.beginPath();
        ctx.roundRect(x - w / 2, y - 50, w, 26, 6);
        ctx.fill();
        ctx.stroke();
        ctx.fillStyle = "#ecf5ff";
        ctx.fillText(name, x, y - 32);
      }
    }
    draw(0);
    return () => cancelAnimationFrame(frame);
  }, [graph.data, stopped]);
  return (
    <figure className="city">
      <div className="city-head">
        <span>{graph.data ? job?.repository : "Example project"}</span>
        <button
          aria-label={stopped ? "Play animation" : "Pause animation"}
          onClick={() => pause(!stopped)}
        >
          {stopped ? <Play size={15} /> : <Pause size={15} />}
        </button>
      </div>
      <canvas
        ref={canvas}
        width={1200}
        height={980}
        aria-label="Animated 3D view of project folders and their connections"
      />
      <figcaption>
        {graph.data
          ? graph.data.nodes.length + " files · Largest folders"
          : "Folder overview"}{" "}
        {job && graph.data ? (
          <a href={"/explore?map=" + encodeURIComponent(job.id)}>
            Open full 3D map ↗
          </a>
        ) : (
          <span>Lines show connections</span>
        )}
      </figcaption>
    </figure>
  );
}
