import { useEffect, useRef } from "react";
import type { GeoJSONSource, Marker } from "maplibre-gl";
import { formatDistance, formatYear } from "../net/format";
import { createPinElement, createTeamElement, fitToCoordinates, useMap } from "./useMap";
import type { LatLng } from "./PinMap";
import { WORLD_CENTER, WORLD_INITIAL_ZOOM } from "../contracts/geo";

export interface RevealGuess extends LatLng {
  team_id: string;
  team: string;
  distance_km?: number;
  year?: number;
  submitted: boolean;
  auto_submitted?: boolean;
}

interface RevealMapProps {
  truth: LatLng;
  guesses: RevealGuess[];
  youTeamId?: string | null;
  className?: string;
  showLine?: boolean;
}

const LINE_SOURCE = "ag-you-line";

/** All-teams reveal map: gold truth star, your emerald pin + animated line. */
export function RevealMap({ truth, guesses, youTeamId, className, showLine = true }: RevealMapProps) {
  const { containerRef, runtime } = useMap({ center: WORLD_CENTER, zoom: WORLD_INITIAL_ZOOM, interactive: true });
  const markersRef = useRef<Marker[]>([]);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    if (!runtime) return;
    const { map, maplibregl } = runtime;
    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];

    const submitted = guesses.filter((guess) => guess.submitted && Number.isFinite(guess.lat) && Number.isFinite(guess.lng));
    const ranked = [...submitted]
      .filter((guess) => typeof guess.distance_km === "number")
      .sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0));
    const topIds = new Set(ranked.slice(0, 3).map((guess) => guess.team_id));
    const ordered = [...guesses].sort((a, b) => {
      if (a.team_id === youTeamId) return 1;
      if (b.team_id === youTeamId) return -1;
      return (a.distance_km ?? Infinity) - (b.distance_km ?? Infinity);
    });

    let teamIndex = 0;
    for (const guess of ordered) {
      if (!guess.submitted || !Number.isFinite(guess.lat) || !Number.isFinite(guess.lng)) continue;
      teamIndex += 1;
      const isYou = guess.team_id === youTeamId;
      const el = isYou
        ? createPinElement("you", "Your pin")
        : createTeamElement(guess.team, teamIndex, {
            top3: topIds.has(guess.team_id),
            auto: guess.auto_submitted,
          });
      if (!isYou) {
        const tip = [
          guess.team,
          typeof guess.distance_km === "number" ? formatDistance(guess.distance_km) : null,
          typeof guess.year === "number" ? formatYear(guess.year) : null,
          guess.auto_submitted ? "auto-submitted" : null,
        ]
          .filter(Boolean)
          .join(" · ");
        el.title = tip;
      }
      const marker = new maplibregl.Marker({ element: el, anchor: "center" })
        .setLngLat([guess.lng, guess.lat])
        .addTo(map);
      markersRef.current.push(marker);
    }

    const truthEl = createPinElement("truth", "True location");
    markersRef.current.push(new maplibregl.Marker({ element: truthEl, anchor: "center" }).setLngLat([truth.lng, truth.lat]).addTo(map));

    const you = guesses.find((guess) => guess.team_id === youTeamId && guess.submitted && Number.isFinite(guess.lat));
    if (showLine && you) {
      if (map.getLayer(LINE_SOURCE)) map.removeLayer(LINE_SOURCE);
      if (map.getSource(LINE_SOURCE)) map.removeSource(LINE_SOURCE);
      map.addSource(LINE_SOURCE, {
        type: "geojson",
        data: {
          type: "Feature",
          properties: {},
          geometry: { type: "LineString", coordinates: [[you.lng, you.lat], [you.lng, you.lat]] },
        },
      });
      map.addLayer({
        id: LINE_SOURCE,
        type: "line",
        source: LINE_SOURCE,
        paint: {
          "line-color": "#0B7A55",
          "line-width": 2.5,
          "line-opacity": 0.85,
          "line-dasharray": [2, 2],
        },
      });
      const reduced =
        typeof window !== "undefined" &&
        typeof window.matchMedia === "function" &&
        window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const startedAt = performance.now();
      const duration = reduced ? 0 : 600;
      const animate = (now: number) => {
        const t = duration === 0 ? 1 : Math.min(1, (now - startedAt) / duration);
        const eased = 1 - (1 - t) ** 3;
        const source = map.getSource(LINE_SOURCE) as GeoJSONSource | undefined;
        source?.setData({
          type: "Feature",
          properties: {},
          geometry: {
            type: "LineString",
            coordinates: [
              [you.lng, you.lat],
              [you.lng + (truth.lng - you.lng) * eased, you.lat + (truth.lat - you.lat) * eased],
            ],
          },
        });
        if (t < 1) frameRef.current = requestAnimationFrame(animate);
      };
      frameRef.current = requestAnimationFrame(animate);

      if (typeof you.distance_km === "number") {
        const label = document.createElement("div");
        label.className = "ag-distance-label";
        label.textContent = formatDistance(you.distance_km);
        markersRef.current.push(
          new maplibregl.Marker({ element: label, anchor: "center", offset: [0, -14] })
            .setLngLat([(you.lng + truth.lng) / 2, (you.lat + truth.lat) / 2])
            .addTo(map),
        );
      }
    }

    const points: Array<[number, number]> = [[truth.lng, truth.lat], ...submitted.map((g) => [g.lng, g.lat] as [number, number])];
    fitToCoordinates(map, points, { padding: 90, maxZoom: 8 });

    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
      frameRef.current = null;
      for (const marker of markersRef.current) {
        try {
          marker.remove();
        } catch {
          // map already removed
        }
      }
      markersRef.current = [];
      try {
        if (map.getLayer(LINE_SOURCE)) map.removeLayer(LINE_SOURCE);
        if (map.getSource(LINE_SOURCE)) map.removeSource(LINE_SOURCE);
      } catch {
        // map already removed
      }
    };
  }, [runtime, truth.lat, truth.lng, guesses, showLine, youTeamId]);

  return (
    <div className={`map-shell${className ? ` ${className}` : ""}`}>
      <div ref={containerRef} className="map-canvas" data-testid="reveal-map" data-loaded={runtime ? "true" : "false"} />
    </div>
  );
}
