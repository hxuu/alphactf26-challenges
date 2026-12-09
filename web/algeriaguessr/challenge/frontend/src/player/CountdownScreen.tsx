import { useEffect, useRef } from "react";
import { CheckCircle2, Download, Radio, TriangleAlert } from "lucide-react";
import { audio } from "../audio/audio";
import { useNow } from "../components/hooks";
import { formatMultiplier } from "../net/format";
import type { LiveGame } from "../net/useLiveGame";
import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const COUNTDOWN_WINDOW_S = 10;

export function CountdownScreen({ game }: { game: LiveGame }) {
  useNow(120);
  const now = game.now();
  const remainingMs = game.countdownEndsAt ? game.countdownEndsAt - now : COUNTDOWN_WINDOW_S * 1000;
  const seconds = Math.max(0, Math.ceil(remainingMs / 1000));
  const lastTickRef = useRef<number | null>(null);
  const progress = Math.max(0, Math.min(1, seconds / COUNTDOWN_WINDOW_S));

  useEffect(() => {
    if (seconds > 3 || seconds < 1) return;
    if (lastTickRef.current === seconds) return;
    lastTickRef.current = seconds;
    audio.tick(seconds <= 1);
  }, [seconds]);

  const rounds = Array.from({ length: Math.max(1, game.totalRounds) }, (_, index) => index + 1);

  return (
    <main
      className="player-body countdown-body mx-auto grid min-h-[calc(100dvh-4rem)] w-full max-w-[1500px] place-items-center px-6 py-10"
      data-testid="countdown-screen"
    >
      <Card className="countdown-sheet w-full max-w-3xl animate-enter gap-0 overflow-hidden p-0 shadow-float">
        <CardHeader className="items-center gap-2 border-b border-border/70 bg-muted/25 px-8 py-6 text-center">
          <span className="section-kicker inline-flex items-center gap-1.5 font-data text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            <Radio className="size-3 text-primary" aria-hidden="true" />
            Session starting
          </span>
          <h1 className="mt-1 max-w-[22ch] text-balance font-display text-4xl leading-[0.95] tracking-[-0.03em] sm:text-5xl">
            {game.title ?? "Session"}
          </h1>
          <p className="countdown-meta mt-1 flex flex-wrap items-center justify-center gap-x-2 gap-y-1 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
            <span>{game.budget ?? 0} CTF points</span>
            <span className="text-border" aria-hidden="true">/</span>
            <span>{game.totalRounds} {game.totalRounds === 1 ? "round" : "rounds"}</span>
            <span className="text-border" aria-hidden="true">/</span>
            <span>{game.isPilot ? "You play as pilot" : "Watching your pilot"}</span>
          </p>
        </CardHeader>

        <CardContent className="flex flex-col items-center gap-6 px-8 py-8">
          <div
            key={seconds > 0 ? seconds : "go"}
            className={cn(
              "countdown-figure animate-pop font-data text-[clamp(104px,15vw,150px)] leading-[0.78] tracking-[-0.09em] tabular-nums",
              seconds <= 3 ? "is-urgent text-destructive" : "text-foreground",
            )}
            data-testid="countdown-number"
            aria-live="polite"
          >
            {seconds > 0 ? seconds : "GO"}
          </div>

          <div className="w-full space-y-2">
            <Progress
              value={progress * 100}
              className={cn(
                "countdown-rail h-1.5 bg-muted",
                seconds <= 3 ? "[&_[data-slot=progress-indicator]]:bg-destructive" : "[&_[data-slot=progress-indicator]]:bg-primary",
              )}
              aria-label="Countdown"
            />
            <div className="flex items-center justify-between font-data text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
              <span>Unlock in</span>
              <span className="tabular-nums">{seconds > 0 ? `${seconds}s` : "Now"}</span>
            </div>
          </div>

          <div className="countdown-foot w-full space-y-4">
            <p className="countdown-note text-center text-sm text-muted-foreground">
              {seconds > 0
                ? "The photo unlocks for every team at the same instant."
                : "Unlocking the encrypted photo."}
            </p>
            <Separator />
            <div className="flex flex-wrap items-center justify-center gap-2">
              <Badge
                variant="outline"
                className={cn(
                  "countdown-status h-6 gap-1.5 px-2.5 font-data text-[9px] uppercase tracking-[0.06em]",
                  game.imageError
                    ? "border-destructive/30 bg-destructive/5 text-destructive"
                    : game.imagePreparing
                      ? "border-gold/35 bg-gold/10 text-gold-foreground"
                      : "border-primary/25 bg-primary/5 text-primary",
                )}
              >
                {game.imageError ? (
                  <TriangleAlert className="size-3" aria-hidden="true" />
                ) : game.imagePreparing ? (
                  <Download className="size-3" aria-hidden="true" />
                ) : (
                  <CheckCircle2 className="size-3" aria-hidden="true" />
                )}
                {game.imageError
                  ? `Photo download issue: ${game.imageError}`
                  : game.imagePreparing
                    ? "Downloading the encrypted photo"
                    : "Encrypted photo ready"}
              </Badge>
            </div>
          </div>
        </CardContent>

        <div className="countdown-rounds flex flex-wrap items-center justify-center gap-1.5 border-t border-border/70 bg-muted/20 px-8 py-4">
          {rounds.map((round) => (
            <span
              key={round}
              className="countdown-round inline-flex h-6 items-center gap-1 rounded-md border border-border/80 bg-card px-2 font-data text-[10px] tabular-nums text-muted-foreground"
            >
              <span className="countdown-round-number">{String(round).padStart(2, "0")}</span>
              {round === 1 && game.multiplier > 1 ? (
                <span className="countdown-round-mult text-gold-foreground">{formatMultiplier(game.multiplier)}</span>
              ) : null}
            </span>
          ))}
        </div>
      </Card>
    </main>
  );
}
