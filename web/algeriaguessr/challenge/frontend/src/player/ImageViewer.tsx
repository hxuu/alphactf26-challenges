import { useCallback, useEffect, useRef, useState } from "react";
import { ImageOff, Minus, Plus, RotateCcw } from "lucide-react";
import { ZOOM_MAX } from "../contracts/constants";
import { useElementSize, useReducedMotion } from "../components/hooks";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

interface ImageViewerProps {
  url: string | null;
  width?: number;
  height?: number;
  loading?: boolean;
  error?: string | null;
  controls?: boolean;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function ImageViewer({ url, width, height, loading, error, controls = true }: ImageViewerProps) {
  const [containerRef, size] = useElementSize<HTMLDivElement>();
  const [natural, setNatural] = useState<{ width: number; height: number } | null>(
    width && height ? { width, height } : null,
  );
  const [scale, setScale] = useState(1);
  const [offset, setOffset] = useState({ x: 0, y: 0 });
  const dragRef = useRef<{ startX: number; startY: number; originX: number; originY: number } | null>(null);
  const reduced = useReducedMotion();

  useEffect(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
    setNatural(width && height ? { width, height } : null);
  }, [url, width, height]);

  const base = (() => {
    if (!natural || size.width === 0 || size.height === 0) return { width: 0, height: 0 };
    const fit = Math.min(size.width / natural.width, size.height / natural.height);
    return { width: natural.width * fit, height: natural.height * fit };
  })();

  const clampOffset = useCallback(
    (x: number, y: number, nextScale: number) => {
      const maxX = Math.max(0, (base.width * nextScale - size.width) / 2);
      const maxY = Math.max(0, (base.height * nextScale - size.height) / 2);
      return { x: clamp(x, -maxX, maxX), y: clamp(y, -maxY, maxY) };
    },
    [base.width, base.height, size.width, size.height],
  );

  const zoomAt = useCallback(
    (nextScaleRaw: number, clientX: number, clientY: number, element: HTMLElement) => {
      const rect = element.getBoundingClientRect();
      const cx = clientX - rect.left - rect.width / 2;
      const cy = clientY - rect.top - rect.height / 2;
      const nextScale = clamp(nextScaleRaw, 1, ZOOM_MAX);
      setScale((currentScale) => {
        const ratio = nextScale / currentScale;
        setOffset((currentOffset) => {
          const x = cx - (cx - currentOffset.x) * ratio;
          const y = cy - (cy - currentOffset.y) * ratio;
          return clampOffset(x, y, nextScale);
        });
        return nextScale;
      });
    },
    [clampOffset],
  );

  const reset = useCallback(() => {
    setScale(1);
    setOffset({ x: 0, y: 0 });
  }, []);

  // Wheel zoom to cursor. Non-passive so the page does not scroll.
  const wheelRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const element = wheelRef.current;
    if (!element) return;
    const onWheel = (event: WheelEvent) => {
      if (!url) return;
      event.preventDefault();
      const factor = Math.exp(-event.deltaY * 0.0016);
      zoomAt(scale * factor, event.clientX, event.clientY, element);
    };
    element.addEventListener("wheel", onWheel, { passive: false });
    return () => element.removeEventListener("wheel", onWheel);
  }, [url, scale, zoomAt]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      const target = event.target as HTMLElement | null;
      const tag = target?.tagName;
      if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || target?.isContentEditable) return;
      if (!url) return;
      if (event.key === "+" || event.key === "=") {
        event.preventDefault();
        const element = wheelRef.current;
        if (element) {
          const rect = element.getBoundingClientRect();
          zoomAt(scale * 1.25, rect.left + rect.width / 2, rect.top + rect.height / 2, element);
        }
      } else if (event.key === "-" || event.key === "_") {
        event.preventDefault();
        const element = wheelRef.current;
        if (element) {
          const rect = element.getBoundingClientRect();
          zoomAt(scale / 1.25, rect.left + rect.width / 2, rect.top + rect.height / 2, element);
        }
      } else if (event.key === "0") {
        event.preventDefault();
        reset();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [url, scale, zoomAt, reset]);

  const assignRef = useCallback(
    (node: HTMLDivElement | null) => {
      wheelRef.current = node;
      containerRef(node);
    },
    [containerRef],
  );

  const zoomCentre = (factor: number) => {
    const element = wheelRef.current;
    if (!element) return;
    const rect = element.getBoundingClientRect();
    zoomAt(scale * factor, rect.left + rect.width / 2, rect.top + rect.height / 2, element);
  };

  return (
    <div className="image-viewer flex h-full min-h-0 flex-col">
      <div
        ref={assignRef}
        className={cn(
          "image-viewer-stage relative flex min-h-0 flex-1 touch-none select-none items-center justify-center overflow-hidden bg-[#ebe5d7]",
          scale > 1 ? "is-zoomed cursor-grabbing" : "cursor-grab",
        )}
        onPointerDown={(event) => {
          if (!url || event.button !== 0) return;
          (event.currentTarget as HTMLElement).setPointerCapture(event.pointerId);
          dragRef.current = {
            startX: event.clientX,
            startY: event.clientY,
            originX: offset.x,
            originY: offset.y,
          };
        }}
        onPointerMove={(event) => {
          const drag = dragRef.current;
          if (!drag) return;
          setOffset(
            clampOffset(
              drag.originX + (event.clientX - drag.startX),
              drag.originY + (event.clientY - drag.startY),
              scale,
            ),
          );
        }}
        onPointerUp={(event) => {
          dragRef.current = null;
          try {
            (event.currentTarget as HTMLElement).releasePointerCapture(event.pointerId);
          } catch {
            // already released
          }
        }}
        onPointerCancel={() => {
          dragRef.current = null;
        }}
        onDoubleClick={(event) => {
          if (!url) return;
          if (scale > 1.01) {
            reset();
          } else {
            zoomAt(2, event.clientX, event.clientY, event.currentTarget);
          }
        }}
      >
        {url ? (
          <div
            className="image-transform relative flex-none will-change-transform"
            style={{
              width: base.width || undefined,
              height: base.height || undefined,
              transform: `translate(${offset.x}px, ${offset.y}px) scale(${scale})`,
              transition: reduced || dragRef.current ? "none" : "transform 120ms ease-out",
            }}
          >
            <img
              src={url}
              alt="Encrypted round photo"
              draggable={false}
              data-testid="round-image"
              data-zoom={scale.toFixed(2)}
              className="block h-full w-full select-none object-contain"
              onLoad={(event) => {
                const target = event.currentTarget;
                if (target.naturalWidth > 0) {
                  setNatural({ width: target.naturalWidth, height: target.naturalHeight });
                }
              }}
            />
          </div>
        ) : (
          <div className="image-placeholder flex max-w-md flex-col items-center gap-2.5 px-8 text-center text-foreground/80">
            {error ? (
              <>
                <span className="grid size-11 place-items-center rounded-xl border border-foreground/10 bg-foreground/5">
                  <ImageOff className="size-5" aria-hidden="true" />
                </span>
                <strong className="text-sm font-medium text-foreground">Photo unavailable</strong>
                <span className="text-xs leading-relaxed text-muted-foreground">{error}</span>
              </>
            ) : (
              <>
                <Spinner className="size-5 text-gold" />
                <strong className="text-sm font-medium text-foreground">
                  {loading ? "Decrypting photo…" : "Waiting for the round to start…"}
                </strong>
                <span className="text-xs leading-relaxed text-muted-foreground">
                  The encrypted image unlocks at round start for every team.
                </span>
              </>
            )}
          </div>
        )}
      </div>

      {controls ? (
        <div className="image-toolbar flex flex-none flex-wrap items-center gap-2 border-t border-border/70 bg-card px-3 py-1.5">
          <Badge
            variant="outline"
            className="zoom-level h-5 min-w-9 justify-center border-border/80 bg-muted/40 px-1.5 font-data text-[10px] tabular-nums text-foreground"
            data-testid="zoom-level"
          >
            {scale.toFixed(scale === 1 ? 0 : 1)}x
          </Badge>
          <div className="image-toolbar-buttons ml-auto flex items-center gap-0.5">
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => zoomCentre(1 / 1.25)}
              aria-label="Zoom out (-)"
              disabled={scale <= 1}
            >
              <Minus className="size-3.5" aria-hidden="true" />
            </Button>
            <Button variant="ghost" size="icon-xs" onClick={reset} aria-label="Reset zoom (0)">
              <RotateCcw className="size-3" aria-hidden="true" />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              onClick={() => zoomCentre(1.25)}
              aria-label="Zoom in (+)"
              disabled={scale >= ZOOM_MAX}
            >
              <Plus className="size-3.5" aria-hidden="true" />
            </Button>
          </div>
          <span className="hidden font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground xl:inline">
            Wheel to zoom · drag to pan
          </span>
        </div>
      ) : null}
    </div>
  );
}
