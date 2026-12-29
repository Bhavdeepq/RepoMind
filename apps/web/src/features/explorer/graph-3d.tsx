"use client";
import { useEffect, useRef, useState } from "react";
import * as THREE from "three";
import { OrbitControls } from "three/examples/jsm/controls/OrbitControls.js";
import type { GraphData } from "./repository-graph";

export function Graph3D({
  data,
  current,
  onSelect,
}: {
  data: GraphData;
  current: string;
  onSelect: (id: string) => void;
}) {
  const host = useRef<HTMLDivElement>(null);
  const [error, setError] = useState(false);
  const [spinning, spin] = useState<boolean | null>(null);
  const [allNames, showAll] = useState(true);
  const [reduced, reduce] = useState(false);
  const running = spinning ?? !reduced;
  const options = useRef({ running, allNames });
  const action = useRef<(command: string) => void>(() => {});
  useEffect(() => {
    options.current = { running, allNames };
  }, [running, allNames]);
  useEffect(() => {
    const media = matchMedia("(prefers-reduced-motion: reduce)");
    const sync = () => reduce(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  const selected = useRef(current);
  const select = useRef(onSelect);
  useEffect(() => {
    selected.current = current;
  }, [current]);
  useEffect(() => {
    select.current = onSelect;
  }, [onSelect]);
  useEffect(() => {
    const container = host.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setError(true);
      return;
    }
    renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    container.appendChild(renderer.domElement);
    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(
      -100,
      100,
      100,
      -100,
      0.1,
      10000,
    );
    camera.position.set(0, 580, 900);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minZoom = 0.25;
    controls.maxZoom = 80;
    controls.autoRotateSpeed = 0.55;
    controls.addEventListener("start", () => spin(false));
    scene.add(new THREE.HemisphereLight(0xe7efff, 0x111c3e, 2));
    const light = new THREE.DirectionalLight(0xffffff, 2);
    light.position.set(20, 60, 40);
    scene.add(light);
    const groups = new Map<string, typeof data.nodes>();
    data.nodes.forEach((n) => {
      const folder = n.path.includes("/")
        ? n.path.slice(0, n.path.lastIndexOf("/"))
        : ".";
      if (!groups.has(folder)) groups.set(folder, []);
      groups.get(folder)!.push(n);
    });
    const points = new Map<string, THREE.Vector3>();
    const objects: THREE.Mesh[] = [];
    const geometry = new THREE.SphereGeometry(1.1, 12, 10);
    const colors = [0x5588ff, 0x78b6ff, 0x68ceff, 0xb3bcff, 0x95bcff, 0x5076ff];
    const entries = [...groups.entries()];
    entries.forEach(([folder, nodes], index) => {
      const angle = index * 2.399963;
      const radius = 12 + Math.sqrt(index) * 12;
      const center = new THREE.Vector3(
        Math.cos(angle) * radius,
        ((index % 5) - 2) * 9,
        Math.sin(angle) * radius,
      );
      nodes.forEach((node, i) => {
        const a = i * 2.399963,
          r = 2.5 + Math.sqrt(i) * 2.8;
        const point = center
          .clone()
          .add(
            new THREE.Vector3(
              Math.cos(a) * r,
              ((i % 5) - 2) * 1.8,
              Math.sin(a) * r,
            ),
          );
        points.set(node.path, point);
        const material = new THREE.MeshStandardMaterial({
          color: colors[index % colors.length],
          roughness: 0.38,
          metalness: 0.25,
        });
        const mesh = new THREE.Mesh(geometry, material);
        mesh.position.copy(point);
        mesh.userData = { id: node.id, path: node.path, folder };
        scene.add(mesh);
        objects.push(mesh);
      });
    });
    const linePositions: number[] = [];
    data.edges.forEach(({ source, target }) => {
      const a = points.get(source),
        b = points.get(target);
      if (a && b) linePositions.push(a.x, a.y, a.z, b.x, b.y, b.z);
    });
    const linesGeometry = new THREE.BufferGeometry();
    linesGeometry.setAttribute(
      "position",
      new THREE.Float32BufferAttribute(linePositions, 3),
    );
    const linesMaterial = new THREE.LineBasicMaterial({
      color: 0x729aff,
      transparent: true,
      opacity: 0.3,
    });
    scene.add(new THREE.LineSegments(linesGeometry, linesMaterial));
    const labels = document.createElement("canvas");
    labels.className = "node-labels";
    labels.setAttribute("aria-hidden", "true");
    container.appendChild(labels);
    const ctx = labels.getContext("2d")!;
    const bounds = new THREE.Box3().setFromPoints([...points.values()]);
    const center = bounds.getCenter(new THREE.Vector3());
    const radius = Math.max(
      12,
      bounds.getBoundingSphere(new THREE.Sphere()).radius * 1.09,
    );
    const extent = Math.max(
      12,
      ...Array.from(points.values(), (p) =>
        Math.hypot(p.x - center.x, p.z - center.z),
      ),
    );
    const height = Math.max(
      12,
      ...Array.from(
        points.values(),
        (p) =>
          (Math.abs(p.y - center.y) * 900 +
            Math.hypot(p.x - center.x, p.z - center.z) * 580) /
          Math.hypot(900, 580),
      ),
    );
    const reset = () => {
      camera.position.copy(center).add(new THREE.Vector3(0, 580, 900));
      controls.target.copy(center);
      camera.zoom = 1;
      camera.updateProjectionMatrix();
      controls.update();
    };
    reset();
    action.current = (command) => {
      if (command === "reset") return reset();
      if (command === "focus") {
        const p = points.get(selected.current);
        if (!p) return;
        camera.position.add(p.clone().sub(controls.target));
        controls.target.copy(p);
        camera.zoom = Math.max(2, radius / 20);
      } else
        camera.zoom = Math.min(
          80,
          Math.max(0.25, camera.zoom * (command === "in" ? 1.35 : 1 / 1.35)),
        );
      camera.updateProjectionMatrix();
      controls.update();
    };
    type Hit = {
      x: number;
      y: number;
      left: number;
      top: number;
      w: number;
      id: string;
      path: string;
    };
    let hits: Hit[] = [],
      hovered = "",
      startX = 0,
      startY = 0;
    function pick(e: PointerEvent) {
      const rect = labels.getBoundingClientRect(),
        x = e.clientX - rect.left,
        y = e.clientY - rect.top;
      return (
        hits.find(
          (h) =>
            h.w && x >= h.left && x <= h.left + h.w && Math.abs(y - h.top) < 9,
        ) ?? hits.find((h) => Math.hypot(h.x - x, h.y - y) < 8)
      );
    }
    renderer.domElement.addEventListener("pointerdown", (e) => {
      startX = e.clientX;
      startY = e.clientY;
    });
    renderer.domElement.addEventListener("pointerup", (e) => {
      if (Math.hypot(startX - e.clientX, startY - e.clientY) < 5) {
        const hit = pick(e);
        if (hit) select.current(hit.id);
      }
    });
    renderer.domElement.addEventListener("pointermove", (e) => {
      hovered = pick(e)?.path ?? "";
      renderer.domElement.title = hovered;
      renderer.domElement.style.cursor = hovered ? "pointer" : "grab";
    });
    renderer.domElement.addEventListener("pointerleave", () => {
      hovered = "";
    });
    const resize = () => {
      const w = container.clientWidth,
        h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      const ratio = w / h;
      camera.right = Math.max(extent, height * ratio) * 1.12;
      camera.left = -camera.right;
      camera.top = camera.right / ratio;
      camera.bottom = -camera.top;
      labels.width = w * renderer.getPixelRatio();
      labels.height = h * renderer.getPixelRatio();
      ctx.setTransform(
        renderer.getPixelRatio(),
        0,
        0,
        renderer.getPixelRatio(),
        0,
        0,
      );
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    let frame = 0,
      last = -100;
    const pos = new THREE.Vector3();
    const neighbors = new Map<string, Set<string>>();
    for (const { source, target } of data.edges) {
      for (const [a, b] of [
        [source, target],
        [target, source],
      ]) {
        if (!neighbors.has(a)) neighbors.set(a, new Set());
        neighbors.get(a)!.add(b);
      }
    }
    const animate = (time: number) => {
      frame = requestAnimationFrame(animate);
      if (time - last < 32) return;
      const dt = Math.min(0.06, (time - last) / 1000);
      last = time;
      controls.autoRotate = options.current.running && !hovered;
      controls.update(dt);
      const w = container.clientWidth,
        h = container.clientHeight;
      if (!w || !h) return;
      const active = hovered || selected.current;
      const scale = (2 * camera.top) / (camera.zoom * h);
      for (const o of objects)
        o.scale.setScalar(scale * (o.userData.path === active ? 6 : 3.2));
      renderer.render(scene, camera);
      ctx.clearRect(0, 0, w, h);
      ctx.font = "12px Arial";
      hits = [];
      for (const o of objects) {
        pos.copy(o.position).project(camera);
        if (Math.abs(pos.x) > 1 || Math.abs(pos.y) > 1) continue;
        const { id, path } = o.userData;
        const hit = {
          x: ((pos.x + 1) * w) / 2,
          y: ((1 - pos.y) * h) / 2,
          id,
          path,
          w: 0,
          left: 0,
          top: 0,
        };
        if (path === selected.current) hits.unshift(hit);
        else hits.push(hit);
      }
      // Find the closest free space in a row without covering another label.
      const rows = Array.from({ length: Math.floor(h / 21) }, () => [
        { lo: 3, hi: w - 3 },
      ]);
      ctx.strokeStyle = "#82afff85";
      for (const hit of hits) {
        const width = ctx.measureText(hit.path.split("/").pop()!).width + 10;
        let best = options.current.allNames
          ? hits.length * 2300 > w * h
            ? 65
            : Math.hypot(w, h)
          : 18;
        let slot: { lo: number; hi: number } | undefined,
          rowIndex = 0;
        for (const [index, row] of rows.entries()) {
          const dy = Math.abs(index * 21 + 11 - hit.y);
          if (dy > best) continue;
          for (const interval of row) {
            if (interval.hi - interval.lo < width) continue;
            for (const origin of [hit.x + 8, hit.x - width - 8]) {
              const left = Math.max(
                interval.lo,
                Math.min(origin, interval.hi - width),
              );
              const distance = Math.abs(left - origin) + dy;
              if (distance >= best) continue;
              best = distance;
              slot = interval;
              rowIndex = index;
              hit.left = left;
            }
          }
        }
        if (!slot) continue;
        hit.top = rowIndex * 21 + 11;
        hit.w = width;
        rows[rowIndex].push({ lo: hit.left + width + 3, hi: slot.hi });
        slot.hi = hit.left - 3;
        ctx.beginPath();
        ctx.moveTo(hit.x, hit.y);
        ctx.lineTo(
          Math.max(hit.left, Math.min(hit.x, hit.left + width)),
          hit.top,
        );
        ctx.stroke();
      }
      for (const hit of hits) {
        if (!hit.w) continue;
        const { left: x, top: y, w: width } = hit;
        const name = hit.path.split("/").pop()!;
        const chosen = hit.path === active;
        ctx.fillStyle = chosen ? "#a9c6ff" : "#091323de";
        ctx.beginPath();
        ctx.roundRect(x, y - 9, width, 18, 4);
        ctx.fill();
        ctx.fillStyle = chosen
          ? "#071634"
          : neighbors.get(active)?.has(hit.path)
            ? "#88dfff"
            : "#dce8ff";
        ctx.fillText(name, x + 5, y + 4);
      }
    };
    animate(0);
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      geometry.dispose();
      linesGeometry.dispose();
      linesMaterial.dispose();
      objects.forEach((o) => (o.material as THREE.Material).dispose());
      renderer.dispose();
      labels.remove();
      renderer.domElement.remove();
    };
  }, [data]);
  return (
    <>
      <div className="graph-tools">
        <button onClick={() => spin(!running)}>
          {running ? "Pause motion" : "Start motion"}
        </button>
        <button onClick={() => showAll(!allNames)} aria-pressed={allNames}>
          {allNames ? "Fewer names" : "More names"}
        </button>
        <button onClick={() => action.current("in")} aria-label="Zoom in">
          +
        </button>
        <button onClick={() => action.current("out")} aria-label="Zoom out">
          −
        </button>
        <button
          onClick={() => {
            spin(false);
            action.current("focus");
          }}
        >
          Focus file
        </button>
        <button onClick={() => action.current("reset")}>Fit all</button>
      </div>
      <div ref={host} className="graph-3d" aria-label="3D repository graph" />
      {error && (
        <p role="alert">
          3D is unavailable on this device. Switch to the 2D map.
        </p>
      )}
      <p className="graph-3d-help">
        Drag to rotate · scroll to zoom · select a name to explore a file. Zoom
        in for crowded names.
      </p>
    </>
  );
}
