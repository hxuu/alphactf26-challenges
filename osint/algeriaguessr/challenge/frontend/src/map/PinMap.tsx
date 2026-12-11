import { useEffect, useRef } from "react";
import type { Marker } from "maplibre-gl";
import { useMap } from "./useMap";
import { WORLD_CENTER, WORLD_INITIAL_ZOOM } from "../contracts/geo";

export interface LatLng {
  lat: number;
  lng: number;
}

interface PinMapProps {
  value?: LatLng;
  onChange?: (value: LatLng) => void;
  readOnly?: boolean;
  className?: string;
}

/** Single-pin world map used inside the round screen. */
export function PinMap({ value, onChange, readOnly = false, className }: PinMapProps) {
  const { containerRef, runtime } = useMap({ center: WORLD_CENTER, zoom: WORLD_INITIAL_ZOOM, interactive: true });
  const markerRef = useRef<Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    if (!runtime) return;
    const { map, maplibregl } = runtime;

    const el = document.createElement("div");
    el.className = "ag-marker ag-marker-you";
    el.appendChild(Object.assign(document.createElement("span"), { className: "ag-marker-inner" }));
    const marker = new maplibregl.Marker({ element: el, anchor: "center", draggable: !readOnly });
    marker.setLngLat(value ? [value.lng, value.lat] : WORLD_CENTER);
    markerRef.current = marker;

    const sync = () => {
      if (!markerRef.current) return;
      const position = markerRef.current.getLngLat();
      onChangeRef.current?.({ lat: position.lat, lng: position.lng });
    };
    marker.on("dragend", sync);
    const onClick = (event: { lngLat: { lat: number; lng: number } }) => {
      if (readOnly || !onChangeRef.current) return;
      marker.setLngLat(event.lngLat);
      onChangeRef.current({ lat: event.lngLat.lat, lng: event.lngLat.lng });
    };
    map.on("click", onClick);

    return () => {
      map.off("click", onClick);
      marker.remove();
      markerRef.current = null;
    };
    // The click handler is stable; re-creating it on every value change would
    // reset the marker mid-drag.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [runtime, readOnly]);

  useEffect(() => {
    if (!markerRef.current || !value) return;
    const current = markerRef.current.getLngLat();
    if (Math.abs(current.lat - value.lat) < 1e-7 && Math.abs(current.lng - value.lng) < 1e-7) return;
    markerRef.current.setLngLat([value.lng, value.lat]);
  }, [value]);

  // Show the marker only once the pilot placed a pin.
  useEffect(() => {
    if (!runtime) return;
    const marker = markerRef.current;
    if (!marker) return;
    if (value) {
      if (!marker.getElement().isConnected) marker.addTo(runtime.map);
    } else {
      marker.remove();
    }
  }, [runtime, value]);

  return (
    <div className={`map-shell${className ? ` ${className}` : ""}`}>
      <div ref={containerRef} className="map-canvas" data-testid="pin-map" data-loaded={runtime ? "true" : "false"} />
      {!readOnly ? <div className="map-hint">Click the camera location</div> : null}
    </div>
  );
}
