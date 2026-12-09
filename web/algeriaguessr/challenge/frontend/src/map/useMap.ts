import { useCallback, useEffect, useRef, useState } from "react";
import type { Map as MapLibreMap } from "maplibre-gl";
import { createMap, type CreateMapOptions, type MapLibreModule } from "./loader";
import "../styles/map.css";

export interface MapRuntime {
  map: MapLibreMap;
  maplibregl: MapLibreModule;
}

export interface UseMapResult {
  containerRef: (node: HTMLDivElement | null) => void;
  runtime: MapRuntime | null;
  error: string | null;
}

/**
 * Creates one MapLibre instance inside a container. MapLibre is imported
 * dynamically inside createMap, so importing this hook is cheap.
 *
 * Creation is driven by a state-held DOM node (not the ref callback) so React
 * StrictMode's setup/cleanup/setup cycle cannot leave a map attached to a
 * detached container.
 */
export function useMap(options: CreateMapOptions = {}): UseMapResult {
  const [node, setNode] = useState<HTMLDivElement | null>(null);
  const [runtime, setRuntime] = useState<MapRuntime | null>(null);
  const [error, setError] = useState<string | null>(null);
  const optionsRef = useRef(options);

  const containerRef = useCallback((element: HTMLDivElement | null) => {
    setNode(element);
  }, []);

  useEffect(() => {
    if (!node) return;
    let cancelled = false;
    let map: MapLibreMap | null = null;
    let observer: ResizeObserver | null = null;

    void createMap(node, optionsRef.current)
      .then(({ map: instance, maplibregl }) => {
        if (cancelled) {
          instance.remove();
          return;
        }
        map = instance;
        const ready = () => {
          if (!cancelled) setRuntime({ map: instance, maplibregl });
        };
        if (instance.loaded()) ready();
        else instance.once("load", ready);
        // Safety net: a style with no visible layers can skip "load" in some
        // headless GPU configurations; "idle" always follows the first render.
        instance.once("idle", ready);
        observer = new ResizeObserver(() => instance.resize());
        observer.observe(node);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        console.warn("map initialization failed", err);
        setError(err instanceof Error ? err.message : "Map failed to load");
      });

    return () => {
      cancelled = true;
      observer?.disconnect();
      observer = null;
      const instance = map;
      map = null;
      setRuntime(null);
      // Let sibling marker effects detach their DOM before the map is removed;
      // MapLibre throws if marker.remove() runs on a removed map.
      if (instance) window.setTimeout(() => instance.remove(), 0);
    };
    // `node` is the only dependency that should recreate the map.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [node]);

  return { containerRef, runtime, error };
}

/** Marker + line helpers shared by the player, reveal, stage and picker maps. */
export function createPinElement(kind: "you" | "pilot" | "exif" | "truth", label?: string): HTMLDivElement {
  const el = document.createElement("div");
  el.className = `ag-marker ag-marker-${kind}`;
  if (label) {
    el.setAttribute("aria-label", label);
    el.title = label;
  }
  const inner = document.createElement("span");
  inner.className = "ag-marker-inner";
  el.appendChild(inner);
  if (kind === "truth") {
    inner.innerHTML =
      '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.6l2.7 6.1 6.7.6-5.1 4.4 1.5 6.6L12 16.8l-5.8 3.5 1.5-6.6L2.6 9.3l6.7-.6z" fill="currentColor"/></svg>';
  }
  return el;
}

export function createTeamElement(
  team: string,
  index: number,
  options: { top3?: boolean; submitted?: boolean; auto?: boolean } = {},
): HTMLDivElement {
  const el = document.createElement("div");
  el.className = `ag-team-marker${options.top3 ? " is-top3" : ""}${
    options.submitted === false ? " is-missing" : ""
  }`;
  const dot = document.createElement("span");
  dot.className = "ag-team-dot";
  const indexLabel = document.createElement("span");
  indexLabel.className = "ag-team-index";
  indexLabel.textContent = String(index + 1);
  dot.appendChild(indexLabel);
  const label = document.createElement("span");
  label.className = "ag-team-name";
  label.textContent = options.auto ? `${team} · auto` : team;
  el.append(dot, label);
  return el;
}

export function fitToCoordinates(
  map: MapLibreMap,
  points: Array<[number, number]>,
  options: { padding?: number; maxZoom?: number } = {},
): void {
  if (points.length === 0) return;
  if (points.length === 1) {
    map.flyTo({ center: points[0], zoom: Math.max(map.getZoom(), 7), duration: 500 });
    return;
  }
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const [lng, lat] of points) {
    minLng = Math.min(minLng, lng);
    maxLng = Math.max(maxLng, lng);
    minLat = Math.min(minLat, lat);
    maxLat = Math.max(maxLat, lat);
  }
  map.fitBounds(
    [
      [minLng, minLat],
      [maxLng, maxLat],
    ],
    { padding: options.padding ?? 70, maxZoom: options.maxZoom ?? 9, duration: 650 },
  );
}
