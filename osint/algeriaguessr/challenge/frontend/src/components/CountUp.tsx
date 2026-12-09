import { useEffect, useRef, useState } from "react";
import { useReducedMotion } from "./hooks";

interface CountUpProps {
  value: number;
  durationMs?: number;
  format?: (value: number) => string;
  className?: string;
  startFrom?: number;
}

/** Animates a numeric value; starts from the previous render on updates. */
export function CountUp({
  value,
  durationMs = 800,
  format = (n) => Math.round(n).toLocaleString("en-US"),
  className,
  startFrom,
}: CountUpProps) {
  const reduced = useReducedMotion();
  const previousRef = useRef(startFrom ?? 0);
  const [display, setDisplay] = useState(startFrom ?? 0);
  const frameRef = useRef<number | null>(null);

  useEffect(() => {
    const from = previousRef.current;
    const to = value;
    previousRef.current = value;
    if (reduced || durationMs <= 0 || from === to) {
      setDisplay(to);
      return;
    }
    const startedAt = performance.now();
    const tick = (now: number) => {
      const progress = Math.min(1, (now - startedAt) / durationMs);
      const eased = 1 - (1 - progress) ** 3;
      setDisplay(from + (to - from) * eased);
      if (progress < 1) {
        frameRef.current = requestAnimationFrame(tick);
      } else {
        setDisplay(to);
      }
    };
    frameRef.current = requestAnimationFrame(tick);
    return () => {
      if (frameRef.current !== null) cancelAnimationFrame(frameRef.current);
    };
  }, [value, durationMs, reduced]);

  return <span className={className}>{format(display)}</span>;
}
