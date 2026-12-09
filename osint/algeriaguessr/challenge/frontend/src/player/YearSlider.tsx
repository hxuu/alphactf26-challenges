import { useRef, type PointerEvent } from "react";
import { YEAR_MAX, YEAR_MIDPOINT, YEAR_MIN } from "../contracts/constants";
import { Slider } from "@/components/ui/slider";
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

const LABELS = [YEAR_MIN, YEAR_MIDPOINT, YEAR_MAX];

function pct(year: number): number {
  return ((year - YEAR_MIN) / (YEAR_MAX - YEAR_MIN)) * 100;
}

export function YearSlider({ value, onChange, disabled = false }: YearSliderProps) {
  const current = value ?? YEAR_MIDPOINT;
  const latestRef = useRef(current);
  latestRef.current = current;

  // A first interaction on the untouched midpoint still has to commit 1928:
  // Radix does not emit a change when the pointer lands on the existing value.
  const commitUntouched = (event: PointerEvent<HTMLDivElement>) => {
    if (!disabled && value === undefined && event.button === 0) {
      onChange(latestRef.current);
    }
  };

  return (
    <section className={cn("year-slider", disabled && "is-disabled")} aria-labelledby="year-heading">
      <div className="year-head flex items-baseline justify-between gap-4">
        <h2
          id="year-heading"
          className="font-data text-[10px] font-medium tracking-[0.14em] text-muted-foreground uppercase"
        >
          Year
        </h2>
        <span
          className={cn(
            "year-value block font-data text-4xl leading-none tracking-[-0.03em] tabular-nums",
            value === undefined && "is-unset text-muted-foreground/35",
            disabled && "text-muted-foreground",
          )}
          data-testid="year-value"
        >
          {value === undefined ? "—" : value}
        </span>
      </div>

      <div className="year-track-wrap mt-2">
        <div
          className="px-3 py-2"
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
              "year-range [&_[data-slot=slider-track]]:h-2.5 [&_[data-slot=slider-track]]:bg-secondary [&_[data-slot=slider-range]]:bg-primary [&_[data-slot=slider-thumb]]:size-7 [&_[data-slot=slider-thumb]]:border-[3px] [&_[data-slot=slider-thumb]]:border-primary [&_[data-slot=slider-thumb]]:bg-card [&_[data-slot=slider-thumb]]:shadow-sm [&_[data-slot=slider-thumb]]:after:-inset-3",
              value === undefined &&
                "[&_[data-slot=slider-range]]:bg-muted-foreground/20 [&_[data-slot=slider-thumb]]:border-muted-foreground/35",
              disabled && "cursor-not-allowed opacity-60",
            )}
          />
        </div>

        <div className="year-ticks relative mx-3 h-1" aria-hidden="true">
          {TICKS.map((year) => (
            <span
              key={year}
              className={cn(
                "year-tick absolute top-0 h-1 w-px -translate-x-1/2 bg-border",
                Math.abs(year - current) < 1 && "is-current bg-primary",
              )}
              style={{ left: `${pct(year)}%` }}
            />
          ))}
        </div>

        <div className="year-labels relative mx-3 mt-1.5 flex justify-between font-data text-[9px] tabular-nums text-muted-foreground" aria-hidden="true">
          {LABELS.map((year) => (
            <span key={year} className={cn("year-label", year === YEAR_MIDPOINT && "text-muted-foreground/60")}>
              {year}
            </span>
          ))}
        </div>
      </div>
    </section>
  );
}
