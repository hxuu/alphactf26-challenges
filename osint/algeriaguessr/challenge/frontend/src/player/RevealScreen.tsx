import { useEffect, useMemo, useRef } from "react";
import { Star } from "lucide-react";
import { REVEAL_SECONDS } from "../contracts/constants";
import { audio } from "../audio/audio";
import { CountUp } from "../components/CountUp";
import { useNow } from "../components/hooks";
import { formatDistance, formatMultiplier, formatPoints, formatTimer, formatYear, isGoldMultiplier } from "../net/format";
import type { LiveGame } from "../net/useLiveGame";
import { RevealMap, type RevealGuess } from "../map/RevealMap";
import { LeaderboardTable } from "./LeaderboardTable";
import { Badge } from "@/components/ui/badge";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Spinner } from "@/components/ui/spinner";
import { cn } from "@/lib/utils";

export function RevealScreen({ game }: { game: LiveGame }) {
  useNow(150);
  const reveal = game.reveal;
  const teamId = game.hello?.team?.id ?? null;
  const playedRef = useRef(false);

  useEffect(() => {
    if (playedRef.current) return;
    playedRef.current = true;
    audio.reveal();
    const timer = window.setTimeout(() => audio.star(), 260);
    return () => window.clearTimeout(timer);
  }, []);

  const guesses = useMemo<RevealGuess[]>(() => {
    if (!reveal) return [];
    return reveal.submissions.map((submission) => ({
      team_id: submission.team_id,
      team: submission.team,
      lat: submission.lat ?? 0,
      lng: submission.lng ?? 0,
      distance_km: submission.distance_km,
      year: submission.year,
      submitted: submission.submitted,
      auto_submitted: submission.auto_submitted,
    }));
  }, [reveal]);

  const mine = useMemo(
    () => reveal?.submissions.find((submission) => submission.team_id === teamId) ?? null,
    [reveal, teamId],
  );

  const now = game.now();
  const remaining = game.revealEndsAt ? Math.max(0, game.revealEndsAt - now) : REVEAL_SECONDS * 1000;
  const progress = Math.max(0, Math.min(1, remaining / (REVEAL_SECONDS * 1000)));

  if (!reveal) {
    return (
      <main
        className="player-body reveal-body mx-auto grid min-h-[calc(100dvh-3.5rem)] w-full place-items-center px-6"
        data-testid="reveal-screen"
      >
        <div className="flex items-center gap-3 text-muted-foreground">
          <Spinner className="size-4" />
          <span className="font-data text-[10px] tracking-[0.08em] uppercase">Reveal loading</span>
        </div>
      </main>
    );
  }

  const submitted = mine?.submitted ?? false;
  const submittedCount = reveal.submissions.filter((submission) => submission.submitted).length;

  return (
    <main
      className="reveal-body mx-auto flex h-[calc(100dvh-3.5rem)] w-full max-w-[1700px] flex-col gap-3 overflow-hidden px-4 py-3 lg:px-6 lg:py-4"
      data-testid="reveal-screen"
    >
      <div className="reveal-strip flex flex-none flex-wrap items-center gap-x-4 gap-y-2 border-b border-border pb-2.5">
        <div className="reveal-strip-title flex items-baseline gap-2 leading-none">
          <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Round</span>
          <strong className="font-display text-3xl font-normal leading-none tracking-[-0.02em]">{reveal.round}</strong>
          <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Reveal</span>
        </div>

        <Badge
          variant="outline"
          className={cn(
            "multiplier-chip h-6 rounded-md px-2 font-data text-[11px] tabular-nums",
            isGoldMultiplier(reveal.multiplier)
              ? "is-gold border-gold/40 bg-gold/15 text-gold-foreground"
              : "border-border bg-secondary/60 text-foreground",
          )}
        >
          {formatMultiplier(reveal.multiplier)}
        </Badge>

        <span className="reveal-count font-data text-[11px] tabular-nums text-muted-foreground">
          {submittedCount} / {reveal.submissions.length} submitted
        </span>
      </div>

      <div className="reveal-grid grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(340px,390px)] gap-4">
        <div className="reveal-map-panel relative min-h-0 overflow-hidden rounded-xl">
          <RevealMap truth={reveal.truth} guesses={guesses} youTeamId={teamId} className="reveal-map h-full w-full" />
          <div className="pointer-events-none absolute bottom-3 left-3 z-10 flex items-center gap-3 rounded-md border border-border/70 bg-card/90 px-2.5 py-1 font-data text-[9px] tracking-[0.04em] text-muted-foreground backdrop-blur">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-primary" aria-hidden="true" />
              You
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Star className="size-2.5 fill-gold text-gold" aria-hidden="true" />
              Truth
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-1.5 rounded-full bg-muted-foreground/50" aria-hidden="true" />
              Teams
            </span>
          </div>
        </div>

        <aside className="reveal-rail flex min-h-0 flex-col gap-3">
          <section className="reveal-truth-strip flex flex-none items-center gap-3 rounded-xl bg-foreground px-4 py-2 text-background">
            <Star className="size-4 shrink-0 fill-gold text-gold" aria-hidden="true" />
            <div className="truth-copy min-w-0 flex-1">
              <span className="truth-label flex items-baseline gap-2 font-data text-[9px] tracking-[0.14em] text-background/50 uppercase">
                Truth
                <span className="truth-coords font-data text-[9px] normal-case tracking-normal tabular-nums text-background/40">
                  {reveal.truth.lat.toFixed(4)}, {reveal.truth.lng.toFixed(4)}
                </span>
              </span>
              <strong className="truth-place block truncate font-display text-2xl leading-tight font-normal">
                {reveal.truth.place_name}
              </strong>
            </div>
            <span className="truth-year shrink-0 font-data text-[2rem] leading-none tracking-[-0.04em] tabular-nums text-gold">
              {formatYear(reveal.truth.year)}
            </span>
          </section>

          <section className="reveal-section reveal-mine flex-none">
            {submitted && mine ? (
              <>
                <div className="flex items-baseline justify-between gap-2">
                  <span className="flex items-baseline gap-2 text-[12px] text-muted-foreground">
                    Weighted round score
                    {mine.auto_submitted ? (
                      <span className="section-note font-data text-[9px] tracking-[0.04em] text-gold-foreground uppercase">
                        Auto
                      </span>
                    ) : null}
                  </span>
                  <strong className="weighted-value font-data text-3xl leading-none font-normal tracking-[-0.03em] tabular-nums text-primary">
                    <CountUp value={mine.weighted_pts} durationMs={800} />
                  </strong>
                </div>

                <div className="reveal-score-table mt-2 border-t border-border/70">
                  <div className="flex items-baseline gap-2 border-b border-border/60 py-1.5 text-[12px]">
                    <span className="w-16 shrink-0">Location</span>
                    <span className="ml-auto font-data tabular-nums">
                      {formatPoints(mine.loc_pts)}
                      <span className="score-denom ml-1 text-[9px] text-muted-foreground">/ 700</span>
                    </span>
                    <span className="reveal-score-detail w-24 shrink-0 text-right font-data text-[11px] tabular-nums text-muted-foreground">
                      {typeof mine.distance_km === "number" ? `${formatDistance(mine.distance_km)} away` : "—"}
                    </span>
                  </div>
                  <div className="flex items-baseline gap-2 py-1.5 text-[12px]">
                    <span className="w-16 shrink-0">Year</span>
                    <span className="ml-auto font-data tabular-nums">
                      {formatPoints(mine.year_pts)}
                      <span className="score-denom ml-1 text-[9px] text-muted-foreground">/ 300</span>
                    </span>
                    <span className="reveal-score-detail w-24 shrink-0 text-right font-data text-[11px] tabular-nums text-muted-foreground">
                      {typeof mine.year_delta === "number"
                        ? `${mine.year_delta} ${mine.year_delta === 1 ? "year" : "years"} off`
                        : "—"}
                    </span>
                  </div>
                </div>
              </>
            ) : (
              <div className="flex items-baseline justify-between border-b border-border/70 pb-2 text-[12px]">
                <span className="text-muted-foreground">No submission</span>
                <span className="font-data tabular-nums text-muted-foreground">0</span>
              </div>
            )}
          </section>

          <section className="reveal-leaderboard flex min-h-0 flex-1 flex-col">
            <div className="flex flex-none items-baseline justify-between border-b border-border pb-1.5">
              <h2 className="font-display text-xl leading-none">Leaderboard</h2>
            </div>
            <div className="mt-0.5 min-h-0 flex-1">
              <ScrollArea className="h-full">
                <LeaderboardTable rows={reveal.leaderboard} yourTeamId={teamId} compact showDelta />
              </ScrollArea>
            </div>
          </section>
        </aside>
      </div>

      <div className="reveal-progress flex flex-none items-center gap-3">
        <Progress
          value={progress * 100}
          className="h-0.5 flex-1 bg-muted [&_[data-slot=progress-indicator]]:bg-gold"
          aria-label="Time until the next round"
        />
        <span className="font-data text-[10px] tabular-nums text-muted-foreground">
          Next round in {formatTimer(remaining)}
        </span>
      </div>
    </main>
  );
}
