import { useMemo, useRef, type PointerEvent } from "react";
import { CalendarClock } from "lucide-react";
import { YEAR_MAX, YEAR_MIN, YEAR_MIDPOINT } from "../contracts/constants";
import { Slider } from "@/components/ui/slider";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

interface YearSliderProps {
  value?: number;
  onChange: (year: number) => void;
  disabled?: boolean;
}

const TICKS = (() => {
  const ticks: number[] = [];
  for (let year = YEAR_MIN; year <= YEAR_MAX; year += 20) ticks.push(year);
  if (ticks[ticks.length - 1] !== YEAR_MAX) ticks.push(YEAR_MAX);
  return ticks;
})();

const LABELS = (() => {
  const labels: number[] = [];
  for (let year = YEAR_MIN; year <= YEAR_MAX; year += 40) labels.push(year);
  labels.push(YEAR_MAX);
  return labels;
})();

function pct(year: number): number {
  return ((year - YEAR_MIN) / (YEAR_MAX - YEAR_MIN)) * 100;
}

export function YearSlider({ value, onChange, disabled = false }: YearSliderProps) {
  const current = value ?? YEAR_MIDPOINT;
  const latestRef = useRef(current);
  latestRef.current = current;
  const labels = useMemo(() => LABELS, []);

  // A first interaction on the untouched midpoint still has to commit 1928:
  // Radix does not emit a change when the pointer lands on the existing value.
  const commitUntouched = (event: PointerEvent<HTMLDivElement>) => {
    if (!disabled && value === undefined && event.button === 0) {
      onChange(latestRef.current);
    }
  };

  return (
    <section className={cn("year-slider", disabled && "is-disabled")} aria-labelledby="year-heading">
      <div className="rail-head year-head flex items-start gap-3">
        <span className="rail-index mt-0.5 font-data text-[10px] font-medium tracking-[0.1em] text-muted-foreground">
          02
        </span>
        <div className="rail-head-copy min-w-0 flex-1">
          <h2 id="year-heading" className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
            <CalendarClock className="size-3.5 text-gold-foreground" aria-hidden="true" />
            Year
          </h2>
          <p className="rail-note mt-0.5 text-[11px] leading-snug text-muted-foreground">
            {value === undefined
              ? "Exact year the photo was taken"
              : disabled
                ? "Read-only for this round"
                : "Drag to adjust the exact year"}
          </p>
        </div>
        <div className="year-readout shrink-0 text-right">
          <span
            className={cn(
              "year-value block font-data text-2xl leading-none tabular-nums",
              value === undefined && "is-unset text-muted-foreground/50",
            )}
            data-testid="year-value"
          >
            {value === undefined ? "—" : value}
          </span>
          <Badge
            variant="outline"
            className={cn(
              "year-state mt-1 h-4 px-1.5 font-data text-[8px] uppercase tracking-[0.08em]",
              value === undefined
                ? "border-dashed border-border bg-transparent text-muted-foreground"
                : "border-primary/25 bg-primary/5 text-primary",
            )}
          >
            {value === undefined ? "Not set" : "Selected"}
          </Badge>
        </div>
      </div>

      <div className="year-track-wrap mt-4">
        <div
          className="px-3"
          data-testid="year-slider"
          aria-valuetext={value === undefined ? "No year chosen" : String(value)}
          onPointerUp={commitUntouched}
        >
          <Slider
            value={[current]}
            min={YEAR_MIN}
            max={YEAR_MAX}
            step={1}
            disabled={disabled}
            aria-label="Guess year"
            onValueChange={(next) => {
              const year = next[0];
              if (typeof year !== "number" || year === current) return;
              latestRef.current = year;
              onChange(year);
            }}
            className={cn(
              "year-range [&_[data-slot=slider-track]]:h-2 [&_[data-slot=slider-track]]:bg-secondary [&_[data-slot=slider-range]]:bg-primary [&_[data-slot=slider-thumb]]:size-6 [&_[data-slot=slider-thumb]]:border-2 [&_[data-slot=slider-thumb]]:border-primary [&_[data-slot=slider-thumb]]:bg-card [&_[data-slot=slider-thumb]]:shadow-sm [&_[data-slot=slider-thumb]]:after:-inset-3",
              value === undefined &&
                "[&_[data-slot=slider-range]]:bg-muted-foreground/20 [&_[data-slot=slider-thumb]]:border-muted-foreground/40",
              disabled && "cursor-not-allowed opacity-60",
            )}
          />
        </div>

        <div className="year-ticks relative mx-3 mt-2 h-1.5" aria-hidden="true">
          {TICKS.map((year) => (
            <span
              key={year}
              className={cn(
                "year-tick absolute top-0 h-1.5 w-px -translate-x-1/2 bg-border",
                Math.abs(year - current) < 1 && "is-current bg-primary",
              )}
              style={{ left: `${pct(year)}%` }}
            />
          ))}
        </div>

        <div className="year-labels relative mx-3 mt-1.5 h-4" aria-hidden="true">
          {labels.map((year) => (
            <span
              key={year}
              className="year-label absolute -translate-x-1/2 font-data text-[9px] tabular-nums text-muted-foreground first:translate-x-0 last:-translate-x-full"
              style={{ left: `${pct(year)}%` }}
            >
              {year}
            </span>
          ))}
        </div>
      </div>

    </section>
  );
}
