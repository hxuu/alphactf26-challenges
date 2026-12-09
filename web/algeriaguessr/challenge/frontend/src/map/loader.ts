import type { Map as MapLibreMap, StyleSpecification } from "maplibre-gl";
import { ALGERIA_BOUNDS } from "../contracts/constants";
import { sameOriginUrl } from "../net/api";

export type MapLibreModule = typeof import("maplibre-gl");

let maplibrePromise: Promise<MapLibreModule> | null = null;
let stylePromise: Promise<StyleSpecification> | null = null;
let rtlConfigured = false;
let protocolConfigured = false;

/**
 * Load MapLibre, register the PMTiles protocol, self-host the RTL text plugin
 * and pull in MapLibre's CSS. Everything is a dynamic import so the Lobby
 * route never parses the map engine.
 */
export async function loadMapLibre(): Promise<MapLibreModule> {
  if (!maplibrePromise) {
    maplibrePromise = (async () => {
      const [maplibregl] = await Promise.all([
        import("maplibre-gl"),
        import("maplibre-gl/dist/maplibre-gl.css"),
      ]);
      if (!protocolConfigured) {
        const { Protocol } = await import("pmtiles");
        maplibregl.addProtocol("pmtiles", new Protocol().tile);
        protocolConfigured = true;
      }
      if (!rtlConfigured) {
        // Self-hosted bundle copied to public/rtl; no external request.
        try {
          void maplibregl.setRTLTextPlugin(sameOriginUrl("/rtl/mapbox-gl-rtl-text.js"), true);
        } catch {
          // already configured in this page
        }
        rtlConfigured = true;
      }
      return maplibregl;
    })();
  }
  return maplibrePromise;
}

export async function getAlgeriaStyle(): Promise<StyleSpecification> {
  if (!stylePromise) {
    stylePromise = (async () => {
      const basemaps = await import("@protomaps/basemaps");
      const flavor = basemaps.namedFlavor("light");
      // Protomaps light, restyled to the AlgeriaGuessr palette: warm land,
      // white roads, restrained emerald water and cool navy labels.
      const palette = {
        ...flavor,
        background: "#F7F5EF",
        earth: "#EFE9DC",
        park_a: "#E8E9DF",
        park_b: "#E1E5D8",
        wood_a: "#E5E8DE",
        wood_b: "#DDE2D7",
        scrub_a: "#E9E8DD",
        scrub_b: "#E1E4D6",
        sand: "#EEE4CF",
        beach: "#F0E6D2",
        pedestrian: "#F2ECDF",
        hospital: "#EFE7DF",
        industrial: "#E9E3D7",
        school: "#EFE9DD",
        aerodrome: "#ECE5D9",
        runway: "#E2DACB",
        water: "#D7E0E1",
        ocean_label: "#4F6266",
        glacier: "#F7F5EF",
        zoo: "#E6E9DE",
        military: "#EBE4D8",
        buildings: "#E4DCCB",
        minor_service_casing: "#E4DDCE",
        minor_casing: "#E4DDCE",
        link_casing: "#E4DDCE",
        major_casing_late: "#E1D9C8",
        highway_casing_late: "#E1D9C8",
        major_casing_early: "#E4DDCE",
        highway_casing_early: "#E4DDCE",
        minor_service: "#FFFDF8",
        minor_a: "#FFFDF8",
        minor_b: "#FBF7EE",
        link: "#FFFDF8",
        major: "#FFFDF8",
        highway: "#FFFDF8",
        other: "#F5F0E5",
        boundaries: "#C2BAA9",
        railway: "#C7BFAD",
        roads_label_minor: "#777266",
        roads_label_minor_halo: "#FBF7EE",
        roads_label_major: "#555B58",
        roads_label_major_halo: "#FBF7EE",
        subplace_label: "#6B756D",
        subplace_label_halo: "#F7F5EF",
        city_label: "#111827",
        city_label_halo: "#F7F5EF",
        state_label: "#7A837B",
        state_label_halo: "#F7F5EF",
        country_label: "#59666D",
        address_label: "#777266",
        address_label_halo: "#FBF7EE",
        regular: "Noto Sans Regular",
        bold: "Noto Sans Medium",
        italic: "Noto Sans Regular",
      };
      const layers = basemaps.layers("protomaps", palette, { lang: "en" });
      const nameField = ["coalesce", ["get", "name:en"], ["get", "name:fr"], ["get", "name"]] as unknown as string;

      const cleaned = layers
        .filter((layer) => layer.id !== "roads_oneway")
        .map((layer) => {
          if (layer.type !== "symbol") return layer;
          const layout = { ...(layer.layout ?? {}) } as Record<string, unknown>;
          // No sprite is self-hosted: drop icon references, keep text labels.
          for (const key of [
            "icon-image",
            "icon-size",
            "icon-rotate",
            "icon-offset",
            "icon-anchor",
            "icon-padding",
            "icon-rotation-alignment",
          ]) {
            delete layout[key];
          }
          layout["text-font"] = [layer.id === "places_country" ? "Noto Sans Medium" : "Noto Sans Regular"];
          if (layer.id !== "address_label" && layer.id !== "roads_shields") {
            layout["text-field"] = nameField;
          }
          return { ...layer, layout } as typeof layer;
        });

      return {
        version: 8,
        name: "AlgeriaGuessr",
        // Built manually: `new URL` percent-encodes the {fontstack}/{range} tokens
        // that MapLibre requires literally.
        glyphs: `${window.location.origin}/glyphs/{fontstack}/{range}.pbf`,
        sources: {
          protomaps: {
            type: "vector",
            url: `pmtiles://${sameOriginUrl("/tiles/algeria.pmtiles")}`,
            attribution:
              '<a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noreferrer">© OpenStreetMap</a> · <a href="https://protomaps.com" target="_blank" rel="noreferrer">Protomaps</a>',
          },
        },
        layers: cleaned,
      } as StyleSpecification;
    })();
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
  const [maplibregl, style] = await Promise.all([loadMapLibre(), getAlgeriaStyle()]);
  const map = new maplibregl.Map({
    container,
    style,
    center: options.center ?? [2.7, 28.2],
    zoom: options.zoom ?? 4.2,
    minZoom: 3.4,
    maxZoom: 14,
    maxBounds: options.maxBounds ?? [
      [ALGERIA_BOUNDS[0][0] - 1.5, ALGERIA_BOUNDS[0][1] - 1.5],
      [ALGERIA_BOUNDS[1][0] + 1.5, ALGERIA_BOUNDS[1][1] + 1.5],
    ],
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
    void Promise.all([loadMapLibre(), getAlgeriaStyle()]).catch(() => undefined);
  };
  if (typeof window === "undefined") return;
  const idle = (window as unknown as { requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number })
    .requestIdleCallback;
  if (idle) idle(run, { timeout: 4000 });
  else window.setTimeout(run, 2500);
}
