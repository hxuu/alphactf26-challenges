import { useEffect, useRef, useState } from "react";
import {
  ArrowLeft,
  Check,
  Copy,
  Crown,
  Flag,
  Images,
  MapPin,
  Medal,
  Sparkles,
  Star,
  Trophy,
} from "lucide-react";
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
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Empty, EmptyDescription, EmptyHeader, EmptyMedia, EmptyTitle } from "@/components/ui/empty";
import { Progress } from "@/components/ui/progress";
import {
  Table,
  TableBody,
  TableCell,
  TableRow,
} from "@/components/ui/table";
import { cn } from "@/lib/utils";

const PODIUM_TONE = {
  1: "border-gold/50 bg-card ring-1 ring-gold/25 shadow-float md:-translate-y-3",
  2: "border-border/80 bg-card",
  3: "border-border/80 bg-card",
} as const;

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
        className="player-body summary-body mx-auto grid min-h-[calc(100dvh-4rem)] w-full max-w-[1500px] place-items-center px-6"
        data-testid="summary-screen"
      >
        <Card className="w-full max-w-xl animate-enter gap-0 overflow-hidden p-0">
          <Empty className="min-h-[24rem] border-0 px-6">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Trophy className="size-4" aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle className="font-display text-3xl font-normal">Session complete</EmptyTitle>
              <EmptyDescription>
                Detailed results are not available in this snapshot. Return to the lobby for the latest standings.
              </EmptyDescription>
            </EmptyHeader>
            <Button onClick={onBack}>Back to Lobby</Button>
          </Empty>
        </Card>
      </main>
    );
  }

  const mapRoundData = summary.rounds.find((round) => round.round === mapRound) ?? null;
  const scorePercent = Math.max(0, Math.min(100, ((yourStanding?.total_ctf_pts ?? 0) / TEAM_SCORE_CAP) * 100));

  return (
    <main
      className="summary-body mx-auto w-full max-w-[1500px] px-5 py-8 lg:px-8 lg:py-10"
      data-testid="summary-screen"
    >
      <header className="summary-head flex flex-wrap items-end justify-between gap-6 border-b border-border pb-7">
        <div className="summary-title-block min-w-0">
          <span className="section-kicker flex items-center gap-1.5 font-data text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
            <Star className="size-3 text-gold" aria-hidden="true" />
            Session complete
          </span>
          <h1 className="mt-3 max-w-[24ch] text-balance font-display text-5xl leading-[0.94] tracking-[-0.035em] sm:text-6xl lg:text-7xl">
            {summary.title}
          </h1>
          <p className="summary-meta mt-4 flex flex-wrap items-center gap-x-2.5 gap-y-1 font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
            <span>{formatPoints(summary.max_possible_score)} session points possible</span>
            <span className="text-border" aria-hidden="true">/</span>
            <span>{summary.ctf_budget} CTF budget</span>
          </p>
        </div>
        <Button variant="outline" className="gap-2" onClick={onBack} data-testid="back-to-lobby">
          <ArrowLeft className="size-4" aria-hidden="true" />
          Back to Lobby
        </Button>
      </header>

      <div className="summary-top mt-8 grid grid-cols-12 gap-6">
        <section className="podium-section col-span-12 xl:col-span-8">
          <div className="mb-4 flex items-end justify-between gap-4">
            <div>
              <span className="section-kicker font-data text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                Session podium
              </span>
              <h2 className="mt-1 font-display text-3xl font-normal leading-none">The top three</h2>
            </div>
            <span className="section-note font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
              Top three by session score
            </span>
          </div>

          <div className="podium grid grid-cols-3 items-end gap-4">
            {podiumOrder.map((standing, index) => {
              if (!standing) {
                return (
                  <div
                    key={`empty-${index}`}
                    className="podium-slot is-empty flex min-h-[11rem] items-center justify-center rounded-xl border border-dashed border-border/70 text-center"
                  >
                    <span className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground/60">
                      No team
                    </span>
                  </div>
                );
              }
              const place = standing.rank;
              const tone = PODIUM_TONE[place as 1 | 2 | 3] ?? PODIUM_TONE[3];
              const Icon = PODIUM_ICON[place as 1 | 2 | 3] ?? Medal;
              return (
                <Card
                  key={standing.team_id}
                  className={cn(
                    "podium-slot animate-enter gap-0 overflow-hidden p-0",
                    `place-${place}`,
                    place === 1 ? "stagger-1" : place === 2 ? "stagger-2" : "stagger-3",
                    tone,
                    standing.team_id === teamId && "is-you",
                  )}
                >
                  <div
                    className={cn(
                      "flex items-center justify-between gap-2 border-b px-4 py-2.5",
                      place === 1 ? "border-gold/25 bg-gold/[0.09]" : "border-border/70 bg-muted/20",
                    )}
                  >
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-6 gap-1 px-2 font-data text-[9px] uppercase tracking-[0.08em]",
                        place === 1
                          ? "border-gold/40 bg-card text-gold-foreground"
                          : "border-border bg-card text-muted-foreground",
                      )}
                    >
                      <Icon className={cn("size-3", place === 1 && "text-gold")} aria-hidden="true" />
                      {place === 1 ? "Champion" : place === 2 ? "Second" : "Third"}
                    </Badge>
                    <span className="podium-rank font-display text-3xl leading-none text-muted-foreground/50">
                      {String(place).padStart(2, "0")}
                    </span>
                  </div>
                  <CardContent className="flex flex-col gap-3 px-4 pb-4 pt-4">
                    <div className="podium-team flex min-h-[3.5rem] items-start gap-2">
                      <strong
                        className={cn(
                          "font-display text-2xl font-normal leading-[1.02]",
                          place === 1 && "text-3xl",
                          standing.team_id === teamId && "text-primary",
                        )}
                      >
                        {standing.team}
                      </strong>
                    </div>
                    <div className="flex items-baseline justify-between gap-2 border-t border-border/60 pt-3">
                      <span className="podium-score font-data text-2xl tabular-nums">
                        {formatPoints(standing.session_score)}
                      </span>
                      <span className="podium-ctf font-data text-[10px] uppercase tracking-[0.06em] text-gold-foreground">
                        +{standing.session_ctf_pts} CTF
                      </span>
                    </div>
                  </CardContent>
                </Card>
              );
            })}
            {podium.length === 0 ? (
              <p className="col-span-3 py-8 text-center text-sm text-muted-foreground">No session standings.</p>
            ) : null}
          </div>
        </section>

        <Card className="session-score-card col-span-12 gap-0 overflow-hidden border-primary/20 p-0 shadow-card xl:col-span-4">
          <CardHeader className="flex flex-row items-end justify-between gap-3 border-b border-border/70 bg-muted/20 px-5 py-4">
            <div>
              <span className="section-kicker flex items-center gap-1.5 font-data text-[9px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                <Sparkles className="size-3 text-primary" aria-hidden="true" />
                Your session
              </span>
              <CardTitle className="mt-1 font-display text-2xl font-normal leading-none">Conversion ledger</CardTitle>
            </div>
            {yourStanding ? (
              <Badge variant="outline" className="section-note h-6 border-primary/25 bg-primary/5 px-2 font-data text-[9px] uppercase tracking-[0.06em] text-primary">
                Rank #{yourStanding.rank}
              </Badge>
            ) : null}
          </CardHeader>

          <CardContent className="space-y-5 px-5 py-5">
            <Table className="ledger-table">
              <TableBody>
                <TableRow className="border-border/60">
                  <TableCell className="pl-0 text-[12px] text-muted-foreground">Session score</TableCell>
                  <TableCell className="pr-0 text-right font-data text-[13px] tabular-nums">
                    {formatPoints(yourStanding?.session_score ?? 0)}
                    <span className="score-denom ml-1 text-[9px] text-muted-foreground">
                      / {formatPoints(summary.max_possible_score)}
                    </span>
                  </TableCell>
                </TableRow>
                <TableRow className="border-border/60">
                  <TableCell className="pl-0 text-[12px] text-muted-foreground">Session CTF</TableCell>
                  <TableCell className="ledger-gold pr-0 text-right font-data text-[13px] tabular-nums text-gold-foreground">
                    +{yourStanding?.session_ctf_pts ?? 0}
                  </TableCell>
                </TableRow>
                <TableRow className="border-0">
                  <TableCell className="pl-0 text-[12px] text-muted-foreground">Total CTF after session</TableCell>
                  <TableCell className="pr-0 text-right font-data text-[13px] tabular-nums">
                    {formatPoints(yourStanding?.total_ctf_pts ?? 0)}
                  </TableCell>
                </TableRow>
              </TableBody>
            </Table>

            <div className="updated-score rounded-xl border border-primary/20 bg-primary/[0.045] p-4">
              <span className="section-kicker font-data text-[9px] font-medium uppercase tracking-[0.14em] text-muted-foreground">
                Updated CTF score
              </span>
              <strong className="updated-score-value mt-1.5 flex items-baseline gap-1 font-data text-4xl font-normal leading-none tracking-[-0.04em] tabular-nums text-primary">
                <CountUp value={yourStanding?.total_ctf_pts ?? 0} durationMs={1000} />
                <span className="score-denom text-[11px] font-normal tracking-normal text-muted-foreground">
                  / {TEAM_SCORE_CAP}
                </span>
              </strong>
              <Progress
                value={scorePercent}
                className="mt-3 h-1.5 bg-primary/10 [&_[data-slot=progress-indicator]]:bg-primary"
              />
            </div>

            {yourStanding ? (
              <div className="standing-line flex items-center justify-between font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                <span>{summary.standings.length} teams ranked</span>
                <span>#{yourStanding.rank}</span>
              </div>
            ) : (
              <p className="standing-line text-xs text-muted-foreground">You were not part of this session.</p>
            )}
          </CardContent>
        </Card>
      </div>

      {challengeFlag ? (
        <Card className="challenge-flag mt-6 gap-0 overflow-hidden border-gold/40 bg-gold/[0.055] p-0 shadow-card">
          <CardContent className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
            <div className="flex min-w-0 items-center gap-3">
              <span className="grid size-10 shrink-0 place-items-center rounded-xl bg-gold/15 text-gold-foreground">
                <Flag className="size-4" aria-hidden="true" />
              </span>
              <div className="min-w-0">
                <span className="font-data text-[9px] font-medium uppercase tracking-[0.14em] text-gold-foreground">
                  Challenge unlocked
                </span>
                <p className="mt-0.5 text-sm text-muted-foreground">
                  You finished a session. Submit this flag on the challenge page.
                </p>
              </div>
            </div>
            <div className="flex min-w-0 items-center gap-2">
              <code className="max-w-[min(24rem,60vw)] truncate rounded-lg border border-gold/30 bg-card px-3 py-2 font-data text-[12px] text-foreground">
                {challengeFlag}
              </code>
              <Button variant="outline" size="sm" className="gap-1.5" onClick={() => void copyFlag()}>
                {flagCopied ? <Check className="size-3.5 text-primary" aria-hidden="true" /> : <Copy className="size-3.5" aria-hidden="true" />}
                {flagCopied ? "Copied" : "Copy"}
              </Button>
            </div>
          </CardContent>
        </Card>
      ) : null}

      <section className="rounds-summary mt-10">
        <div className="mb-4 flex items-end justify-between gap-4 border-b border-border pb-3">
          <div>
            <span className="section-kicker flex items-center gap-1.5 font-data text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
              <Images className="size-3 text-primary" aria-hidden="true" />
              Round breakdown
            </span>
            <h2 className="mt-1 font-display text-3xl font-normal leading-none">The full run</h2>
          </div>
          <span className="section-note font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
            {summary.rounds.length} {summary.rounds.length === 1 ? "round" : "rounds"}
          </span>
        </div>

        {summary.rounds.length === 0 ? (
          <Empty className="min-h-[12rem] border border-dashed border-border/70">
            <EmptyHeader>
              <EmptyMedia variant="icon">
                <Images className="size-4" aria-hidden="true" />
              </EmptyMedia>
              <EmptyTitle>No rounds recorded</EmptyTitle>
              <EmptyDescription>This session has no round results to display.</EmptyDescription>
            </EmptyHeader>
          </Empty>
        ) : (
          <Card className="gap-0 overflow-hidden p-0">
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
                    <AccordionTrigger className="summary-round-head gap-4 px-4 py-3 hover:bg-muted/30 hover:no-underline">
                      <span className="round-index w-8 shrink-0 font-data text-[10px] text-muted-foreground">
                        R{String(round.round).padStart(2, "0")}
                      </span>
                      <span className="summary-thumb block w-16 shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted">
                        <AspectRatio ratio={4 / 3}>
                          {round.summary_image_url ? (
                            <img
                              src={resolveMediaUrl(round.summary_image_url)}
                              alt={`Round ${round.round} thumbnail`}
                              loading="lazy"
                              className="h-full w-full object-cover"
                            />
                          ) : (
                            <span className="grid h-full w-full place-items-center font-data text-[8px] uppercase text-muted-foreground">
                              No image
                            </span>
                          )}
                        </AspectRatio>
                      </span>
                      <span className="summary-round-title min-w-0 flex-1 text-left">
                        <strong className="block truncate text-[13px] font-medium">{round.truth.place_name}</strong>
                        <span className="summary-round-facts mt-0.5 block font-data text-[9px] uppercase tracking-[0.05em] text-muted-foreground">
                          Truth {formatYear(round.truth.year)}
                          <span aria-hidden="true"> / </span>
                          {formatMultiplier(round.multiplier)}
                          {round.voided ? " / voided" : ""}
                        </span>
                      </span>
                      {round.voided ? (
                        <Badge variant="outline" className="h-4 border-destructive/25 bg-destructive/5 px-1.5 font-data text-[8px] uppercase text-destructive">
                          Void
                        </Badge>
                      ) : null}
                      <span className="summary-round-score w-16 shrink-0 text-right font-data text-[13px] tabular-nums">
                        {round.voided ? "—" : submitted ? formatPoints(mine?.weighted_pts ?? 0) : "0"}
                      </span>
                    </AccordionTrigger>

                    <AccordionContent className="summary-round-body px-4 pb-4">
                      <dl className="summary-facts grid grid-cols-2 gap-3 rounded-lg border border-border/70 bg-muted/20 p-3 sm:grid-cols-4">
                        <div>
                          <dt className="font-data text-[8px] uppercase tracking-[0.08em] text-muted-foreground">
                            Your result
                          </dt>
                          <dd className="mt-0.5 text-[12px]">
                            {submitted
                              ? `${formatDistance(mine?.distance_km ?? 0)} away / ${mine?.year_delta ?? "—"}y off`
                              : "No submission"}
                          </dd>
                        </div>
                        <div>
                          <dt className="font-data text-[8px] uppercase tracking-[0.08em] text-muted-foreground">
                            Location
                          </dt>
                          <dd className="mt-0.5 font-data text-[12px] tabular-nums">{mine?.loc_pts ?? 0} / 700</dd>
                        </div>
                        <div>
                          <dt className="font-data text-[8px] uppercase tracking-[0.08em] text-muted-foreground">
                            Year
                          </dt>
                          <dd className="mt-0.5 font-data text-[12px] tabular-nums">{mine?.year_pts ?? 0} / 300</dd>
                        </div>
                        <div>
                          <dt className="font-data text-[8px] uppercase tracking-[0.08em] text-muted-foreground">
                            Weighted
                          </dt>
                          <dd className="mt-0.5 font-data text-[12px] tabular-nums text-primary">
                            {formatPoints(mine?.weighted_pts ?? 0)}
                          </dd>
                        </div>
                      </dl>

                      <div className="summary-round-actions mt-3 flex flex-wrap items-center gap-3">
                        {mine?.auto_submitted ? (
                          <span className="inline-flex items-center gap-1 font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                            <MapPin className="size-3" aria-hidden="true" />
                            Auto-submitted at 0:00
                          </span>
                        ) : null}
                        <Button
                          variant="ghost"
                          size="xs"
                          className="rail-action ml-auto gap-1.5 font-data text-[9px] uppercase tracking-[0.06em] text-primary"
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
          </Card>
        )}
      </section>
    </main>
  );
}
