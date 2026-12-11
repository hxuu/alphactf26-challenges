import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { WORLD_CENTER, WORLD_INITIAL_ZOOM, WORLD_MAX_BOUNDS, WORLD_MAX_ZOOM, WORLD_MIN_ZOOM } from "../contracts/geo";

export type MapLibreModule = typeof import("maplibre-gl");

let maplibrePromise: Promise<MapLibreModule> | null = null;
let stylePromise: Promise<StyleSpecification> | null = null;

/**
 * Load MapLibre and its CSS. Everything is a dynamic import so the Lobby route
 * never parses the map engine.
 */
export async function loadMapLibre(): Promise<MapLibreModule> {
  if (!maplibrePromise) {
    maplibrePromise = (async () => {
      const [maplibregl] = await Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl.css"),
      ]);
      return maplibregl;
    })();
  }
  return maplibrePromise;
}

/**
 * World basemap: OpenStreetMap raster tiles, softened to the warm paper
 * palette. Raster keeps city-level zoom readable without shipping a vector
 * tile package or a glyph server.
 */
export async function getWorldStyle(): Promise<StyleSpecification> {
  if (!stylePromise) {
    stylePromise = Promise.resolve({
      version: 8,
      name: "AlphaGuesser",
      sources: {
        basemap: {
          type: "raster",
          tiles: ["https://tile.openstreetmap.org/{z}/{x}/{y}.png"],
          tileSize: 256,
          minzoom: 0,
          maxzoom: 19,
          attribution:
            '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap contributors</a>',
        },
      },
      layers: [
        {
          id: "background",
          type: "background",
          paint: { "background-color": "#F7F5EF" },
        },
        {
          id: "basemap",
          type: "raster",
          source: "basemap",
          paint: {
            "raster-opacity": 0.9,
            "raster-saturation": -0.45,
            "raster-contrast": -0.08,
            "raster-hue-rotate": 6,
            "raster-brightness-min": 0.04,
            "raster-brightness-max": 0.99,
          },
        },
      ],
    } as StyleSpecification);
  }
  // Each MapLibre instance mutates the style spec it is given; never share the
  // same object between the round map, expanded map and reveal map.
  const base = await stylePromise;
  return JSON.parse(JSON.stringify(base)) as StyleSpecification;
}

export interface CreateMapOptions {
  center?: [number, number];
  zoom?: number;
  interactive?: boolean;
  maxBounds?: [[number, number], [number, number]];
  attribution?: boolean;
}

export async function createMap(
  container: HTMLElement,
  options: CreateMapOptions = {},
): Promise<{ map: MapLibreMap; maplibregl: MapLibreModule }> {
  const [maplibregl, style] = await Promise.all([loadMapLibre(), getWorldStyle()]);
  const map = new maplibregl.Map({
    container,
    style,
    center: options.center ?? WORLD_CENTER,
    zoom: options.zoom ?? WORLD_INITIAL_ZOOM,
    minZoom: WORLD_MIN_ZOOM,
    maxZoom: WORLD_MAX_ZOOM,
    maxBounds: options.maxBounds ?? WORLD_MAX_BOUNDS,
    interactive: options.interactive ?? true,
    dragRotate: false,
    pitchWithRotate: false,
    touchPitch: false,
    attributionControl: false,
    canvasContextAttributes: { antialias: true },
  });
  if (options.attribution !== false) {
    map.addControl(new maplibregl.AttributionControl({ compact: true }), "bottom-right");
  }
  if (options.interactive !== false) {
    map.addControl(new maplibregl.NavigationControl({ showCompass: false, visualizePitch: false }), "top-right");
  }
  map.touchZoomRotate.disableRotation();
  map.keyboard.disableRotation();
  map.on("error", (event) => {
    if (import.meta.env.DEV) console.warn("maplibre error", event.error);
  });
  return { map, maplibregl };
}

/** Warm the map chunks on idle after the Lobby paints. */
export function prefetchMap(): void {
  const run = () => {
    void Promise.all([loadMapLibre(), getWorldStyle()]).catch(() => undefined);
  };
  if (typeof window === "undefined") return;
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 });
  else window.setTimeout(run, 2500);
}
