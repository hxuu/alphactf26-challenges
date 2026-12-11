import { useEffect, useRef } from "react";
import type { Marker } from "maplibre-gl";
import { createPinElement, useMap } from "./useMap";
import type { LatLng } from "./PinMap";
import { WORLD_CENTER, WORLD_INITIAL_ZOOM } from "../contracts/geo";

interface PinPickerMapProps {
  pin?: LatLng | null;
  exifPin?: LatLng | null;
  onChange?: (value: LatLng) => void;
  readOnly?: boolean;
  className?: string;
  focus?: (LatLng & { nonce: number }) | null;
  testId?: string;
}

/**
 * Camera-pin picker used by /contribute and the admin workbench. Click places
 * the typed camera pin, drag adjusts it, and an optional EXIF camera pin is
 * rendered separately so reviewers can compare.
 */
export function PinPickerMap({
  pin,
  exifPin,
  onChange,
  readOnly = false,
  className,
  focus,
  testId = "pin-picker-map",
}: PinPickerMapProps) {
  const { containerRef, runtime } = useMap({ center: WORLD_CENTER, zoom: WORLD_INITIAL_ZOOM, interactive: true });
  const pinMarkerRef = useRef<Marker | null>(null);
  const exifMarkerRef = useRef<Marker | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const nonceRef = useRef<number | null>(null);

  useEffect(() => {
    if (!runtime) return;
    const { map, maplibregl } = runtime;

    const pinEl = createPinElement("you", "Camera position");
    const pinMarker = new maplibregl.Marker({ element: pinEl, anchor: "center", draggable: !readOnly });
    pinMarkerRef.current = pinMarker;
    pinMarker.on("dragend", () => {
      const position = pinMarker.getLngLat();
      onChangeRef.current?.({ lat: position.lat, lng: position.lng });
    });

    const exifEl = createPinElement("exif", "EXIF GPS camera position");
    const exifMarker = new maplibregl.Marker({ element: exifEl, anchor: "center" });
    exifMarkerRef.current = exifMarker;

    const onClick = (event: { lngLat: { lat: number; lng: number } }) => {
      if (readOnly || !onChangeRef.current) return;
      pinMarker.setLngLat(event.lngLat).addTo(map);
      onChangeRef.current({ lat: event.lngLat.lat, lng: event.lngLat.lng });
    };
    map.on("click", onClick);

    return () => {
      map.off("click", onClick);
      pinMarker.remove();
      exifMarker.remove();
      pinMarkerRef.current = null;
      exifMarkerRef.current = null;
    };
  }, [runtime, readOnly]);

  useEffect(() => {
    const marker = pinMarkerRef.current;
    if (!runtime || !marker) return;
    if (pin) {
      const current = marker.getLngLat();
      if (!current || Math.abs(current.lat - pin.lat) > 1e-7 || Math.abs(current.lng - pin.lng) > 1e-7) {
        marker.setLngLat([pin.lng, pin.lat]);
      }
      if (!marker.getElement().isConnected) marker.addTo(runtime.map);
    } else {
      marker.remove();
    }
  }, [runtime, pin]);

  useEffect(() => {
    const marker = exifMarkerRef.current;
    if (!runtime || !marker) return;
    if (exifPin) {
      marker.setLngLat([exifPin.lng, exifPin.lat]).addTo(runtime.map);
    } else {
      marker.remove();
    }
  }, [runtime, exifPin]);

  useEffect(() => {
    if (!runtime || !focus || nonceRef.current === focus.nonce) return;
    nonceRef.current = focus.nonce;
    runtime.map.flyTo({ center: [focus.lng, focus.lat], zoom: Math.max(runtime.map.getZoom(), 9), duration: 650 });
  }, [runtime, focus]);

  return (
    <div className={`map-shell${className ? ` ${className}` : ""}`}>
      <div ref={containerRef} className="map-canvas" data-testid={testId} data-loaded={runtime ? "true" : "false"} />
      {!readOnly ? <div className="map-hint">Click the exact camera position · drag to adjust</div> : null}
      {exifPin ? (
        <div className="map-legend">
          <span className="legend-item">
            <span className="legend-dot legend-you" /> Camera pin
          </span>
          <span className="legend-item">
            <span className="legend-dot legend-exif" /> EXIF GPS
          </span>
        </div>
      ) : null}
    </div>
  );
}
