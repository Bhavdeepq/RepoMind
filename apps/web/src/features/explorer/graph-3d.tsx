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
    const camera = new THREE.PerspectiveCamera(42, 1, 0.1, 2000);
    camera.position.set(0, 80, 180);
    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.minDistance = 15;
    controls.maxDistance = 650;
    scene.add(new THREE.HemisphereLight(0xe7f4db, 0x172323, 2));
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
    const colors = [0xc3e697, 0x78b6cc, 0xf0bb81, 0xc0a4db, 0x85c6a9, 0xe79f8f];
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
      color: 0x9bbfa0,
      transparent: true,
      opacity: 0.3,
    });
    scene.add(new THREE.LineSegments(linesGeometry, linesMaterial));
    const raycaster = new THREE.Raycaster(),
      pointer = new THREE.Vector2();
    let startX = 0,
      startY = 0;
    function down(e: PointerEvent) {
      startX = e.clientX;
      startY = e.clientY;
    }
    function hover(e: PointerEvent) {
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(objects)[0];
      renderer.domElement.title = hit?.object.userData.path ?? "";
    }
    function click(e: PointerEvent) {
      if (Math.hypot(e.clientX - startX, e.clientY - startY) > 5) return;
      const rect = renderer.domElement.getBoundingClientRect();
      pointer.set(
        ((e.clientX - rect.left) / rect.width) * 2 - 1,
        -((e.clientY - rect.top) / rect.height) * 2 + 1,
      );
      raycaster.setFromCamera(pointer, camera);
      const hit = raycaster.intersectObjects(objects)[0];
      if (hit) select.current(hit.object.userData.id);
    }
    renderer.domElement.addEventListener("pointerdown", down);
    renderer.domElement.addEventListener("pointerup", click);
    renderer.domElement.addEventListener("pointermove", hover);
    const resize = () => {
      const w = container.clientWidth,
        h = container.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
    };
    const observer = new ResizeObserver(resize);
    observer.observe(container);
    resize();
    const reduced = matchMedia("(prefers-reduced-motion: reduce)");
    let frame = 0;
    const animate = () => {
      frame = requestAnimationFrame(animate);
      if (!reduced.matches) scene.rotation.y += 0.0007;
      objects.forEach((o) => {
        const active = o.userData.path === selected.current;
        o.scale.setScalar(active ? 1.9 : 1);
      });
      controls.update();
      renderer.render(scene, camera);
    };
    animate();
    return () => {
      cancelAnimationFrame(frame);
      observer.disconnect();
      controls.dispose();
      geometry.dispose();
      linesGeometry.dispose();
      linesMaterial.dispose();
      objects.forEach((o) => (o.material as THREE.Material).dispose());
      renderer.dispose();
      renderer.domElement.remove();
    };
  }, [data]);
  return (
    <>
      <div ref={host} className="graph-3d" aria-label="3D repository graph" />
      {error && (
        <p role="alert">
          3D is unavailable on this device. Switch to the 2D map.
        </p>
      )}
      <p className="graph-3d-help">
        Drag to rotate · scroll to zoom · click a dot to select a file. Use the
        file selector above for keyboard navigation. Lines show resolved
        imports; use the 2D map to see their direction.
      </p>
    </>
  );
}
