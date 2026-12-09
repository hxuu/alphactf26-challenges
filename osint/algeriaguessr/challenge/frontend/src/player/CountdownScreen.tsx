import { useEffect, useRef } from "react";
import { Download, TriangleAlert } from "lucide-react";
import { audio } from "../audio/audio";
import { useNow } from "../components/hooks";
import type { LiveGame } from "../net/useLiveGame";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

const COUNTDOWN_WINDOW_S = 10;

export function CountdownScreen({ game }: { game: LiveGame }) {
  useNow(120);
  const now = game.now();
  const remainingMs = game.countdownEndsAt ? game.countdownEndsAt - now : COUNTDOWN_WINDOW_S * 1000;
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const lastTickRef = useRef<number | null>(null);
  const progress = Math.max(0, Math.min(1, seconds / COUNTDOWN_WINDOW_S));
  const urgent = seconds > 0 && seconds <= 3;

  useEffect(() => {
    if (seconds > 3 || seconds < 1) return;
    if (lastTickRef.current === seconds) return;
    lastTickRef.current = seconds;
    audio.tick(seconds <= 1);
  }, [seconds]);

  return (
    <main
      className="player-body countdown-body mx-auto grid min-h-[calc(100dvh-3.5rem)] w-full place-items-center px-6 py-10"
      data-testid="countdown-screen"
    >
      <div className="countdown-sheet w-full max-w-2xl animate-enter text-center">
        <h1 className="countdown-title mx-auto max-w-[20ch] text-balance font-display text-4xl leading-[0.96] tracking-[-0.03em] sm:text-5xl">
          {game.title ?? "Session"}
        </h1>
        <p className="countdown-meta mt-3 font-data text-[11px] tracking-[0.02em] text-muted-foreground">
          {game.totalRounds} {game.totalRounds === 1 ? "round" : "rounds"}
          <span className="mx-2 text-border" aria-hidden="true">
            /
          </span>
          {game.budget ?? 0} CTF
          <span className="mx-2 text-border" aria-hidden="true">
            /
          </span>
          {game.isPilot ? "You are pilot" : "Watching your pilot"}
        </p>

        <div className="mx-auto mt-8 h-px w-full max-w-md bg-border" aria-hidden="true" />

        <div
          key={seconds > 0 ? seconds : "go"}
          className={cn(
            "countdown-figure animate-pop font-data text-[clamp(140px,24vw,280px)] leading-[0.76] tracking-[-0.09em] tabular-nums",
            urgent ? "is-urgent text-destructive" : "text-foreground",
          )}
          data-testid="countdown-number"
          aria-live="polite"
        >
          {seconds > 0 ? seconds : "GO"}
        </div>

        <div className="mx-auto mt-8 w-full max-w-xl">
          <Progress
            value={progress * 100}
            className={cn(
              "countdown-rail h-1.5 bg-muted",
              urgent ? "[&_[data-slot=progress-indicator]]:bg-destructive" : "[&_[data-slot=progress-indicator]]:bg-primary",
            )}
            aria-label="Countdown"
          />
          <div className="mt-2 flex items-center justify-between font-data text-[10px] tabular-nums text-muted-foreground">
            <span>{seconds > 0 ? `Unlock in ${seconds}s` : "Unlocking"}</span>
          </div>
        </div>

        {game.imageError || game.imagePreparing ? (
          <div
            className={cn(
              "countdown-status mt-6 inline-flex items-center gap-1.5 font-data text-[10px] tracking-[0.04em]",
              game.imageError ? "text-destructive" : "text-muted-foreground",
            )}
          >
            {game.imageError ? (
              <TriangleAlert className="size-3" aria-hidden="true" />
            ) : (
              <Download className="size-3 animate-pulse" aria-hidden="true" />
            )}
            {game.imageError ? game.imageError : "Preparing photo"}
          </div>
        ) : null}
      </div>
    </main>
  );
}
