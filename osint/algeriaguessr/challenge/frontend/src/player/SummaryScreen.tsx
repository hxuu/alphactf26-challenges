import { useEffect, useRef, useState } from "react";
import { ArrowLeft, Check, Copy, Crown, Flag, MapPin, Medal } from "lucide-react";
import { audio } from "../audio/audio";
import { CountUp } from "../components/CountUp";
import { TEAM_SCORE_CAP } from "../contracts/constants";
import { formatDistance, formatMultiplier, formatPoints, formatYear } from "../net/format";
import { api, resolveMediaUrl } from "../net/api";
import type { LiveGame } from "../net/useLiveGame";
import type { SessionSummaryRound } from "../contracts/protocol";
import { RevealMap, type RevealGuess } from "../map/RevealMap";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { cn } from "@/lib/utils";

const PODIUM_ICON = {
  1: Crown,
  2: Medal,
  3: Medal,
} as const;

export function SummaryScreen({ game, onBack }: { game: LiveGame; onBack: () => void }) {
  const summary = game.summary;
  const teamId = game.hello?.team?.id ?? null;
  const [expanded, setExpanded] = useState<number | null>(null);
  const [mapRound, setMapRound] = useState<number | null>(null);
  const [challengeFlag, setChallengeFlag] = useState<string | null>(null);
  const [flagCopied, setFlagCopied] = useState(false);
  const playedRef = useRef(false);

  useEffect(() => {
    if (playedRef.current) return;
    playedRef.current = true;
    audio.fanfare();
  }, []);

  useEffect(() => {
    let cancelled = false;
    void api<{ flag: string }>("/api/flag")
      .then((response) => {
        if (!cancelled) setChallengeFlag(response.flag);
      })
      .catch(() => {
        // Locked until the team settles a session; no UI noise.
      });
    return () => {
      cancelled = true;
    };
  }, []);

  const copyFlag = async () => {
    if (!challengeFlag) return;
    try {
      await navigator.clipboard.writeText(challengeFlag);
      setFlagCopied(true);
      window.setTimeout(() => setFlagCopied(false), 1800);
    } catch {
      // Clipboard can be unavailable in insecure contexts; the flag stays selectable.
    }
  };

  const yourStanding = summary?.standings.find((standing) => standing.team_id === teamId);
  const podium = summary ? [...summary.standings].sort((a, b) => a.rank - b.rank).slice(0, 3) : [];
  const podiumOrder = [podium[1], podium[0], podium[2]];

  const roundGuesses = (round: SessionSummaryRound | null): RevealGuess[] => {
    if (!round) return [];
    return round.submissions.map((submission) => ({
      team_id: submission.team_id,
      team: submission.team,
      lat: submission.lat ?? 0,
      lng: submission.lng ?? 0,
      distance_km: submission.distance_km,
      year: submission.year,
      submitted: submission.submitted,
      auto_submitted: submission.auto_submitted,
    }));
  };

  if (!summary) {
    return (
      <main
        className="player-body summary-body mx-auto grid min-h-[calc(100dvh-3.5rem)] w-full max-w-[1500px] place-items-center px-6"
        data-testid="summary-screen"
      >
        <div className="text-center">
          <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Session complete</span>
          <h1 className="mt-2 font-display text-4xl font-normal">Results unavailable</h1>
          <Button className="mt-6" onClick={onBack}>
            Back to Lobby
          </Button>
        </div>
      </main>
    );
  }

  const mapRoundData = summary.rounds.find((round) => round.round === mapRound) ?? null;
  const scorePercent = Math.max(0, Math.min(100, ((yourStanding?.total_ctf_pts ?? 0) / TEAM_SCORE_CAP) * 100));

  return (
    <main className="summary-body mx-auto w-full max-w-[1440px] px-5 py-7 lg:px-8 lg:py-9" data-testid="summary-screen">
      <header className="summary-head flex flex-wrap items-end justify-between gap-4 border-b border-border pb-5">
        <div className="summary-title-block min-w-0">
          <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Session complete</span>
          <h1 className="mt-2 max-w-[24ch] text-balance font-display text-5xl leading-[0.94] tracking-[-0.035em] sm:text-6xl">
            {summary.title}
          </h1>
        </div>
        <Button variant="outline" className="gap-2" onClick={onBack} data-testid="back-to-lobby">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Lobby
        </Button>
      </header>

      <section className="session-score-card mt-6 overflow-hidden rounded-xl border border-primary/15 bg-card">
        <div className="flex flex-wrap items-stretch">
          <div className="min-w-[15rem] flex-1 px-6 py-5">
            <div className="flex items-center justify-between gap-3">
              <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Session score</span>
              {yourStanding ? (
                <span className="font-data text-[10px] text-muted-foreground">Rank #{yourStanding.rank}</span>
              ) : null}
            </div>
            <div className="mt-2 flex items-baseline gap-2">
              <span className="font-data text-6xl leading-[0.86] tracking-[-0.05em] tabular-nums">
                {formatPoints(yourStanding?.session_score ?? 0)}
              </span>
              <span className="font-data text-[10px] text-muted-foreground">/ {formatPoints(summary.max_possible_score)}</span>
            </div>
          </div>

          <div className="hidden w-px self-stretch bg-border/70 sm:block" aria-hidden="true" />

          <div className="min-w-[12rem] px-6 py-5">
            <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Session CTF</span>
            <div className="ledger-gold mt-2 font-data text-3xl leading-none tabular-nums text-gold-foreground">
              +{yourStanding?.session_ctf_pts ?? 0}
            </div>
            <div className="mt-3 flex items-baseline justify-between gap-3 text-[11px] text-muted-foreground">
              <span>Total CTF</span>
              <span className="font-data tabular-nums text-foreground">{formatPoints(yourStanding?.total_ctf_pts ?? 0)}</span>
            </div>
          </div>

          <div className="updated-score min-w-[14rem] flex-1 border-t border-primary/15 bg-primary/[0.045] px-6 py-5 sm:border-t-0 sm:border-l">
            <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">
              Updated CTF score
            </span>
            <div className="mt-2 flex items-baseline gap-1 font-data text-4xl leading-none tracking-[-0.04em] tabular-nums text-primary">
              <CountUp value={yourStanding?.total_ctf_pts ?? 0} durationMs={1000} />
              <span className="score-denom text-[10px] font-normal tracking-normal text-muted-foreground">
                / {TEAM_SCORE_CAP}
              </span>
            </div>
            <Progress
              value={scorePercent}
              className="mt-3 h-1 bg-primary/10 [&_[data-slot=progress-indicator]]:bg-primary"
            />
          </div>
        </div>
      </section>

      <section className="mt-9">
        <div className="flex items-baseline justify-between border-b border-border pb-2">
          <h2 className="font-display text-2xl leading-none">Session podium</h2>
          <span className="font-data text-[10px] text-muted-foreground">{summary.standings.length} teams</span>
        </div>

        <div className="podium mt-6 grid grid-cols-3 items-end gap-3 sm:gap-5">
          {podiumOrder.map((standing, index) => {
            if (!standing) {
              return (
                <div
                  key={`empty-${index}`}
                  className="podium-slot is-empty flex min-h-[10rem] items-center justify-center rounded-xl border border-dashed border-border/70"
                >
                  <span className="font-data text-[10px] tracking-[0.08em] text-muted-foreground/60 uppercase">No team</span>
                </div>
              );
            }
            const place = standing.rank;
            const Icon = PODIUM_ICON[place as 1 | 2 | 3] ?? Medal;
            return (
              <div
                key={standing.team_id}
                className={cn(
                  "podium-slot animate-enter",
                  `place-${place}`,
                  place === 1 ? "stagger-1" : place === 2 ? "stagger-2" : "stagger-3",
                  standing.team_id === teamId && "is-you",
                )}
              >
                <div
                  className={cn(
                    "overflow-hidden rounded-xl border bg-card",
                    place === 1 ? "border-gold/50 sm:-translate-y-4" : "border-border/80",
                  )}
                >
                  {place === 1 ? <div className="h-1 bg-gold" aria-hidden="true" /> : null}
                  <div className="flex items-center justify-between gap-2 px-4 pt-3">
                    <span
                      className={cn(
                        "inline-flex items-center gap-1.5 font-data text-[9px] tracking-[0.1em] uppercase",
                        place === 1 ? "text-gold-foreground" : "text-muted-foreground",
                      )}
                    >
                      <Icon className={cn("size-3", place === 1 && "text-gold")} aria-hidden="true" />
                      {place === 1 ? "Champion" : place === 2 ? "Second" : "Third"}
                    </span>
                    <span className="podium-rank font-display text-3xl leading-none text-muted-foreground/25">
                      {place}
                    </span>
                  </div>
                  <div className="px-4 pb-4 pt-2">
                    <strong
                      className={cn(
                        "podium-team block font-display text-2xl leading-[1.05] font-normal",
                        place === 1 && "text-3xl",
                        standing.team_id === teamId && "text-primary",
                      )}
                    >
                      {standing.team}
                    </strong>
                    <div className="mt-4 flex items-baseline justify-between gap-2 border-t border-border/60 pt-2">
                      <span className="podium-score font-data text-2xl tabular-nums">
                        {formatPoints(standing.session_score)}
                      </span>
                      <span className="podium-ctf font-data text-[10px] text-gold-foreground">
                        +{standing.session_ctf_pts} CTF
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            );
          })}
          {podium.length === 0 ? (
            <p className="col-span-3 py-8 text-center text-sm text-muted-foreground">No session standings.</p>
          ) : null}
        </div>
      </section>

      <section className="rounds-summary mt-9">
        <div className="flex items-baseline justify-between border-b border-border pb-2">
          <h2 className="font-display text-2xl leading-none">Round breakdown</h2>
          <span className="font-data text-[10px] text-muted-foreground">
            {summary.rounds.length} {summary.rounds.length === 1 ? "round" : "rounds"}
          </span>
        </div>

        {summary.rounds.length === 0 ? (
          <p className="py-10 text-sm text-muted-foreground">No rounds recorded.</p>
        ) : (
          <Accordion
            type="single"
            collapsible
            value={expanded === null ? "" : String(expanded)}
            onValueChange={(value) => setExpanded(value ? Number(value) : null)}
            className="summary-round-list"
          >
            {summary.rounds.map((round) => {
              const mine = round.submissions.find((submission) => submission.team_id === teamId);
              const submitted = mine?.submitted ?? false;
              return (
                <AccordionItem key={round.round} value={String(round.round)} className="summary-round border-border/70">
                  <AccordionTrigger className="summary-round-head items-center gap-3 px-1 py-2.5 hover:no-underline">
                    <span className="round-index w-7 shrink-0 font-data text-[10px] text-muted-foreground">
                      R{String(round.round).padStart(2, "0")}
                    </span>
                    <span className="summary-thumb block w-14 shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted">
                      <AspectRatio ratio={4 / 3}>
                        {round.summary_image_url ? (
                          <img
                            src={resolveMediaUrl(round.summary_image_url)}
                            alt={`Round ${round.round} thumbnail`}
                            loading="lazy"
                            className="h-full w-full object-cover"
                          />
                        ) : (
                          <span className="grid h-full w-full place-items-center font-data text-[8px] text-muted-foreground uppercase">
                            No image
                          </span>
                        )}
                      </AspectRatio>
                    </span>
                    <span className="summary-round-title min-w-0 flex-1 text-left">
                      <strong className="block truncate text-[13px] font-medium">{round.truth.place_name}</strong>
                      <span className="summary-round-facts mt-0.5 block font-data text-[9px] tracking-[0.04em] text-muted-foreground">
                        {formatYear(round.truth.year)}
                        <span aria-hidden="true"> · </span>
                        {formatMultiplier(round.multiplier)}
                        {round.voided ? " · voided" : ""}
                      </span>
                    </span>
                    {round.voided ? (
                      <Badge variant="outline" className="h-4 shrink-0 border-destructive/25 bg-destructive/5 px-1.5 font-data text-[8px] text-destructive uppercase">
                        Void
                      </Badge>
                    ) : null}
                    <span className="summary-round-score w-14 shrink-0 text-right font-data text-[13px] tabular-nums">
                      {round.voided ? "—" : submitted ? formatPoints(mine?.weighted_pts ?? 0) : "0"}
                    </span>
                  </AccordionTrigger>

                  <AccordionContent className="summary-round-body px-1 pb-4">
                    <dl className="summary-facts grid grid-cols-2 gap-4 border-t border-border/60 pt-3 sm:grid-cols-4">
                      <div>
                        <dt className="font-data text-[8px] tracking-[0.08em] text-muted-foreground uppercase">Your result</dt>
                        <dd className="mt-0.5 text-[12px]">
                          {submitted
                            ? `${formatDistance(mine?.distance_km ?? 0)} away / ${mine?.year_delta ?? "—"}y off`
                            : "No submission"}
                        </dd>
                      </div>
                      <div>
                        <dt className="font-data text-[8px] tracking-[0.08em] text-muted-foreground uppercase">Location</dt>
                        <dd className="mt-0.5 font-data text-[12px] tabular-nums">{mine?.loc_pts ?? 0} / 700</dd>
                      </div>
                      <div>
                        <dt className="font-data text-[8px] tracking-[0.08em] text-muted-foreground uppercase">Year</dt>
                        <dd className="mt-0.5 font-data text-[12px] tabular-nums">{mine?.year_pts ?? 0} / 300</dd>
                      </div>
                      <div>
                        <dt className="font-data text-[8px] tracking-[0.08em] text-muted-foreground uppercase">Weighted</dt>
                        <dd className="mt-0.5 font-data text-[12px] tabular-nums text-primary">
                          {formatPoints(mine?.weighted_pts ?? 0)}
                        </dd>
                      </div>
                    </dl>

                    <div className="summary-round-actions mt-3 flex flex-wrap items-center gap-3">
                      {mine?.auto_submitted ? (
                        <span className="inline-flex items-center gap-1 font-data text-[9px] tracking-[0.04em] text-muted-foreground uppercase">
                          <MapPin className="size-3" aria-hidden="true" />
                          Auto at 0:00
                        </span>
                      ) : null}
                      <Button
                        variant="ghost"
                        size="xs"
                        className="rail-action ml-auto gap-1.5 font-data text-[9px] tracking-[0.04em] text-primary uppercase"
                        onClick={() => setMapRound(mapRound === round.round ? null : round.round)}
                      >
                        <MapPin className="size-3" aria-hidden="true" />
                        {mapRound === round.round ? "Hide all pins" : "Show all pins"}
                      </Button>
                    </div>

                    {mapRound === round.round ? (
                      <div className="summary-map mt-3 h-64 overflow-hidden rounded-lg border border-border/70">
                        <RevealMap
                          truth={round.truth}
                          guesses={roundGuesses(mapRoundData)}
                          youTeamId={teamId}
                          className="summary-map-canvas h-full w-full"
                        />
                      </div>
                    ) : null}
                  </AccordionContent>
                </AccordionItem>
              );
            })}
          </Accordion>
        )}
      </section>

      {challengeFlag ? (
        <div className="challenge-flag mt-8 flex flex-wrap items-center gap-x-3 gap-y-2 border-y border-gold/30 bg-gold/[0.04] px-4 py-2.5">
          <Flag className="size-3.5 shrink-0 text-gold-foreground" aria-hidden="true" />
          <span className="font-data text-[9px] tracking-[0.1em] text-gold-foreground uppercase">Challenge flag</span>
          <code className="min-w-0 flex-1 truncate font-data text-[12px] text-foreground">{challengeFlag}</code>
          <Button variant="ghost" size="xs" className="gap-1.5" onClick={() => void copyFlag()}>
            {flagCopied ? <Check className="size-3 text-primary" aria-hidden="true" /> : <Copy className="size-3" aria-hidden="true" />}
            {flagCopied ? "Copied" : "Copy"}
          </Button>
        </div>
      ) : null}
    </main>
  );
}
