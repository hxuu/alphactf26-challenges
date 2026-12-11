import { useEffect, useRef } from "react";
import type { Marker } from "maplibre-gl";
import { createPinElement, createTeamElement, fitToCoordinates, useMap } from "./useMap";
import type { LatLng } from "./PinMap";
import { WORLD_CENTER, WORLD_INITIAL_ZOOM } from "../contracts/geo";

export interface TrackPoint extends LatLng {
  id: string;
  label: string;
  submitted?: boolean;
  year?: number;
}

interface TrackMapProps {
  truth?: LatLng | null;
  points: TrackPoint[];
  className?: string;
}

/** Admin replay map: stable pins, no re-fit on every playback step. */
export function TrackMap({ truth, points, className }: TrackMapProps) {
  const { containerRef, runtime } = useMap({ center: WORLD_CENTER, zoom: WORLD_INITIAL_ZOOM, interactive: true });
  const markersRef = useRef<Marker[]>([]);
  const fittedTruthRef = useRef<string | null>(null);

  useEffect(() => {
    if (!runtime) return;
    const { map, maplibregl } = runtime;
    for (const marker of markersRef.current) marker.remove();
    markersRef.current = [];

    points.forEach((point, index) => {
      const el = createTeamElement(point.label, index, { submitted: point.submitted !== false });
      if (point.year) el.title = `${point.label} · ${point.year}`;
      markersRef.current.push(
        new maplibregl.Marker({ element: el, anchor: "center" }).setLngLat([point.lng, point.lat]).addTo(map),
      );
    });

    if (truth) {
      markersRef.current.push(
        new maplibregl.Marker({ element: createPinElement("truth", "Truth"), anchor: "center" })
          .setLngLat([truth.lng, truth.lat])
          .addTo(map),
      );
      const signature = `${truth.lat.toFixed(5)}:${truth.lng.toFixed(5)}`;
      if (fittedTruthRef.current !== signature) {
        fittedTruthRef.current = signature;
        fitToCoordinates(
          map,
          [[truth.lng, truth.lat], ...points.map((point) => [point.lng, point.lat] as [number, number])],
          { padding: 80, maxZoom: 9 },
        );
      }
    }

    return () => {
      for (const marker of markersRef.current) {
        try {
          marker.remove();
        } catch {
          // map already removed
        }
      }
      markersRef.current = [];
    };
  }, [runtime, points, truth]);

  return (
    <div className={`map-shell${className ? ` ${className}` : ""}`}>
      <div ref={containerRef} className="map-canvas" data-testid="track-map" data-loaded={runtime ? "true" : "false"} />
    </div>
  );
}
