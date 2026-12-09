import { useEffect, useMemo, useRef } from "react";
import { ArrowRight, MapPin, Sparkles, Star, Trophy } from "lucide-react";
import { REVEAL_SECONDS } from "../contracts/constants";
import { audio } from "../audio/audio";
import { CountUp } from "../components/CountUp";
import { useNow } from "../components/hooks";
import { formatDistance, formatMultiplier, formatPoints, formatTimer, formatYear, isGoldMultiplier } from "../net/format";
import type { LiveGame } from "../net/useLiveGame";
import { RevealMap, type RevealGuess } from "../map/RevealMap";
import { LeaderboardTable } from "./LeaderboardTable";
import { Badge } from "@/components/ui/badge";
import { Card } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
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
        className="player-body reveal-body mx-auto grid min-h-[calc(100dvh-4rem)] w-full max-w-[1700px] place-items-center px-6"
        data-testid="reveal-screen"
      >
        <Card className="w-full max-w-xl animate-enter gap-0 overflow-hidden p-0">
          <Empty className="min-h-[22rem] border-0">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Spinner className="size-4" />
              </EmptyMedia>
              <EmptyTitle className="font-display text-2xl font-normal">Reveal loading</EmptyTitle>
              <EmptyDescription>The all-teams pin map arrives in a moment.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        </Card>
      </main>
    );
  }

  const submitted = mine?.submitted ?? false;
  const submittedCount = reveal.submissions.filter((submission) => submission.submitted).length;

  return (
    <main
      className="reveal-body mx-auto flex h-[calc(100dvh-4rem)] w-full max-w-[1700px] flex-col gap-3 overflow-hidden px-4 py-4 lg:px-6"
      data-testid="reveal-screen"
    >
      <Card className="reveal-strip flex flex-none flex-row flex-wrap items-center gap-x-3 gap-y-2 border-border/80 px-4 py-2.5 shadow-card">
        <div className="reveal-strip-title flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-lg border border-gold/30 bg-gold/10 text-gold-foreground">
            <MapPin className="size-4" aria-hidden="true" />
          </span>
          <div>
            <span className="eyebrow block font-data text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
              All teams' pins
            </span>
            <strong className="block text-[15px] font-semibold leading-tight">Round {reveal.round} reveal</strong>
          </div>
        </div>

        <Separator orientation="vertical" className="hidden h-8 sm:block" />

        <Badge
          variant="outline"
          className={cn(
            "multiplier-chip h-7 px-2 font-data text-[11px] tabular-nums",
            isGoldMultiplier(reveal.multiplier)
              ? "is-gold border-gold/40 bg-gold/15 text-gold-foreground"
              : "border-border bg-secondary/70 text-foreground",
          )}
        >
          {formatMultiplier(reveal.multiplier)}
        </Badge>

        <Separator orientation="vertical" className="hidden h-8 sm:block" />

        <span className="reveal-count font-data text-[11px] text-muted-foreground">
          <strong className="text-sm font-medium text-foreground tabular-nums">{submittedCount}</strong> submitted /{" "}
          {reveal.submissions.length} teams
        </span>

        <span className="spacer flex-1" />

        <span className="reveal-next flex items-center gap-1.5 font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
          Next round
          <ArrowRight className="size-3" aria-hidden="true" />
          <span className="tabular-nums text-foreground">{formatTimer(remaining)}</span>
        </span>
      </Card>

      <div className="reveal-grid grid min-h-0 flex-1 grid-cols-[minmax(0,2fr)_minmax(340px,1fr)] gap-3">
        <Card className="reveal-map-panel min-h-0 gap-0 overflow-hidden border-border/80 p-0 shadow-card">
          <div className="relative min-h-0 flex-1">
            <RevealMap truth={reveal.truth} guesses={guesses} youTeamId={teamId} className="reveal-map h-full w-full" />
          </div>
          <div className="flex flex-none items-center gap-4 border-t border-border/70 bg-muted/20 px-4 py-2 font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-primary" aria-hidden="true" />
              Your pin
            </span>
            <span className="inline-flex items-center gap-1.5">
              <Star className="size-2.5 text-gold" aria-hidden="true" />
              Truth
            </span>
            <span className="inline-flex items-center gap-1.5">
              <span className="size-2 rounded-full bg-muted-foreground/50" aria-hidden="true" />
              Other teams
            </span>
            <span className="ml-auto hidden xl:inline">Drag to explore · scroll to zoom</span>
          </div>
        </Card>

        <aside className="reveal-rail flex min-h-0 flex-col gap-3">
          <section className="reveal-truth-strip flex flex-none items-center gap-3 rounded-xl bg-foreground px-4 py-3.5 text-background shadow-card">
            <span className="truth-mark grid size-10 shrink-0 place-items-center rounded-lg bg-background/10 text-gold">
              <Star className="size-5 fill-gold" aria-hidden="true" />
            </span>
            <div className="truth-copy min-w-0 flex-1">
              <span className="truth-label block font-data text-[9px] uppercase tracking-[0.16em] text-background/55">
                Truth
              </span>
              <strong className="block truncate font-display text-2xl font-normal leading-tight text-background">
                {reveal.truth.place_name}
              </strong>
              <span className="truth-coords mt-0.5 block font-data text-[9px] tabular-nums text-background/55">
                {reveal.truth.lat.toFixed(4)}, {reveal.truth.lng.toFixed(4)}
              </span>
            </div>
            <span className="truth-year shrink-0 font-data text-4xl leading-none tracking-[-0.04em] tabular-nums text-gold">
              {formatYear(reveal.truth.year)}
            </span>
          </section>

          <Card className="reveal-section reveal-mine flex-none gap-0 overflow-hidden border-border/80 p-0 shadow-card">
            <div className="flex items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5">
              <span className="section-kicker flex items-center gap-1.5 font-data text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                <Sparkles className="size-3 text-primary" aria-hidden="true" />
                Your round
              </span>
              {mine?.auto_submitted ? (
                <Badge variant="outline" className="section-note h-4 border-gold/35 bg-gold/10 px-1.5 font-data text-[8px] uppercase tracking-[0.06em] text-gold-foreground">
                  Auto-submitted
                </Badge>
              ) : null}
            </div>

            {submitted && mine ? (
              <>
                <Table className="reveal-score-table">
                  <TableHeader>
                    <TableRow className="border-border/70 bg-muted/20 hover:bg-muted/20">
                      <TableHead className="h-8 pl-4 text-[9px]">Score</TableHead>
                      <TableHead className="h-8 text-right text-[9px]">Points</TableHead>
                      <TableHead className="h-8 pr-4 text-right text-[9px]">Detail</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    <TableRow className="border-border/60">
                      <TableCell className="pl-4 text-[12px]">Location</TableCell>
                      <TableCell className="reveal-score-points text-right font-data text-[12px] tabular-nums">
                        {formatPoints(mine.loc_pts)}{" "}
                        <span className="score-denom text-[9px] text-muted-foreground">/ 700</span>
                      </TableCell>
                      <TableCell className="reveal-score-detail pr-4 text-right font-data text-[11px] tabular-nums text-muted-foreground">
                        {typeof mine.distance_km === "number" ? `${formatDistance(mine.distance_km)} away` : "—"}
                      </TableCell>
                    </TableRow>
                    <TableRow className="border-border/60">
                      <TableCell className="pl-4 text-[12px]">Year</TableCell>
                      <TableCell className="reveal-score-points text-right font-data text-[12px] tabular-nums">
                        {formatPoints(mine.year_pts)}{" "}
                        <span className="score-denom text-[9px] text-muted-foreground">/ 300</span>
                      </TableCell>
                      <TableCell className="reveal-score-detail pr-4 text-right font-data text-[11px] tabular-nums text-muted-foreground">
                        {typeof mine.year_delta === "number"
                          ? `${mine.year_delta} ${mine.year_delta === 1 ? "year" : "years"} off`
                          : "—"}
                      </TableCell>
                    </TableRow>
                  </TableBody>
                </Table>

                <div className="weighted-score flex items-center gap-2.5 border-t border-border/70 bg-primary/[0.045] px-4 py-3">
                  <span className="section-kicker font-data text-[9px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                    Weighted round score
                  </span>
                  <strong className="weighted-value ml-auto font-data text-2xl font-normal tabular-nums text-primary">
                    <CountUp value={mine.weighted_pts} durationMs={800} />
                  </strong>
                  <Badge
                    variant="outline"
                    className={cn(
                      "multiplier-readout h-5 border-border bg-card px-1.5 font-data text-[9px] tabular-nums",
                      isGoldMultiplier(reveal.multiplier) && "is-gold border-gold/35 bg-gold/10 text-gold-foreground",
                    )}
                  >
                    {formatMultiplier(reveal.multiplier)}
                  </Badge>
                </div>
              </>
            ) : (
              <Empty className="min-h-[10rem] border-0 px-4 py-6">
                <EmptyHeader>
                  <EmptyMedia variant="icon">
                    <MapPin className="size-4" aria-hidden="true" />
                  </EmptyMedia>
                  <EmptyTitle>No submission</EmptyTitle>
                  <EmptyDescription>Your team scored 0 this round.</EmptyDescription>
                </EmptyHeader>
              </Empty>
            )}
          </Card>

          <Card className="reveal-leaderboard flex min-h-0 flex-1 flex-col gap-0 overflow-hidden border-border/80 p-0 shadow-card">
            <div className="flex flex-none items-center justify-between gap-2 border-b border-border/70 px-4 py-2.5">
              <span className="section-kicker flex items-center gap-1.5 font-data text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                <Trophy className="size-3 text-gold" aria-hidden="true" />
                Global leaderboard
              </span>
              <span className="section-note font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                After round {reveal.round}
              </span>
            </div>
            <div className="min-h-0 flex-1">
              <ScrollArea className="h-full">
                <LeaderboardTable rows={reveal.leaderboard} yourTeamId={teamId} compact showDelta />
              </ScrollArea>
            </div>
          </Card>
        </aside>
      </div>

      <div className="reveal-progress flex flex-none items-center gap-3">
        <Progress
          value={progress * 100}
          className="h-1 flex-1 bg-muted [&_[data-slot=progress-indicator]]:bg-gold"
          aria-label="Time until the next round"
        />
        <span className="font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
          Next round in {formatTimer(remaining)}
        </span>
      </div>
    </main>
  );
}
