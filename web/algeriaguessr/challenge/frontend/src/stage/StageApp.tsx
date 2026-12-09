import { useEffect, useMemo, useRef } from "react";
import { Link, useNavigate } from "react-router-dom";
import {
  Crown,
  LayoutDashboard,
  MapPin,
  Medal,
  MonitorPlay,
  Presentation,
  Radio,
  Star,
  Trophy,
} from "lucide-react";
import { LoginScreen } from "../components/LoginScreen";
import { Logo } from "../components/Logo";
import { MuteButton } from "../components/MuteButton";
import { ConnectionBadge } from "../components/ConnectionBadge";
import { ToastHost, useToasts } from "../components/Toasts";
import { useNow, useSurfaceEnvironment } from "../components/hooks";
import { audio } from "../audio/audio";
import { devLogin, logout } from "../net/auth";
import { useSession } from "../net/useSession";
import { useLiveGame } from "../net/useLiveGame";
import { TEAM_COUNT, REVEAL_SECONDS, TEAM_SCORE_CAP } from "../contracts/constants";
import { formatDistance, formatMultiplier, formatPoints, formatTimer, formatYear, isGoldMultiplier } from "../net/format";
import { RevealMap, type RevealGuess } from "../map/RevealMap";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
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

export default function StageApp() {
  const { me, loading, refresh } = useSession();
  const navigate = useNavigate();
  useSurfaceEnvironment();

  if (loading) {
    return (
      <div className="dark grid min-h-dvh place-items-center bg-background">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Spinner className="size-5 text-primary" />
          <span className="font-data text-[10px] uppercase tracking-[0.16em]">Loading stage</span>
        </div>
      </div>
    );
  }

  if (!me?.authenticated || me.scope !== "stage") {
    return (
      <LoginScreen
        scope="stage"
        mode={me?.mode}
        title="Stage view"
        subtitle="Authenticate the venue projector. Read-only, no answers before Reveal."
        tokenLabel="Stage Display Token"
        cta="Open stage view"
        onAuthed={refresh}
        foot={
          <>
            <Link to="/">Player</Link>
            <Link to="/contribute">Author</Link>
            <Link to="/admin">Admin</Link>
          </>
        }
      >
        {me?.mode === "local" ? (
          <div className="quick-login mt-6 space-y-3 rounded-xl border border-border/80 bg-card p-4 shadow-card">
            <div className="flex items-center justify-between gap-3">
              <strong className="flex items-center gap-2 text-[13px] font-semibold">
                <MonitorPlay className="size-3.5 text-primary" aria-hidden="true" />
                Local Dev Quick-Login
              </strong>
              <Badge variant="secondary" className="h-5 px-2 font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                No passwords
              </Badge>
            </div>
            <Separator />
            <div className="grid gap-1.5 sm:grid-cols-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                className="justify-start gap-2"
                onClick={async () => {
                  await devLogin("stage");
                  await refresh();
                }}
              >
                <Presentation className="size-3.5" aria-hidden="true" />
                Stage Projector
              </Button>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="justify-start gap-2 text-muted-foreground"
                onClick={async () => {
                  await devLogin("admin");
                  navigate("/admin");
                }}
              >
                <LayoutDashboard className="size-3.5" aria-hidden="true" />
                Admin
              </Button>
            </div>
          </div>
        ) : null}
      </LoginScreen>
    );
  }

  return <StageView onLogout={async () => { await logout(); await refresh(); }} />;
}

function StageView({ onLogout }: { onLogout: () => void }) {
  const game = useLiveGame({ bootstrap: true, observeOnly: true });
  const toasts = useToasts();
  useNow(100);
  const now = game.now();
  const pushedRef = useRef(0);

  useEffect(() => {
    const fresh = game.errors.filter((error) => error.id > pushedRef.current);
    if (fresh.length === 0) return;
    pushedRef.current = Math.max(...fresh.map((error) => error.id));
    for (const error of fresh) {
      // The venue socket is read-only; a rejected pilot command is engine
      // noise, never something the room can act on.
      if (/only team sockets may pilot/i.test(error.message)) continue;
      toasts.push("error", "Stage notice", error.message);
    }
  }, [game.errors, toasts]);

  const seconds = game.countdownEndsAt ? Math.max(0, Math.ceil((game.countdownEndsAt - now) / 1000)) : null;
  const lastTickRef = useRef<number | null>(null);
  useEffect(() => {
    if (seconds === null || seconds > 3 || seconds < 1 || lastTickRef.current === seconds) return;
    lastTickRef.current = seconds;
    audio.tick(seconds <= 1);
  }, [seconds]);

  const roundRemaining = game.paused
    ? game.pausedRemainingMs ?? 0
    : game.deadlineAt
      ? Math.max(0, game.deadlineAt - now)
      : null;
  const roundSeconds = roundRemaining !== null ? Math.ceil(roundRemaining / 1000) : null;
  const lastRoundTickRef = useRef<number | null>(null);
  useEffect(() => {
    if (roundSeconds === null || roundSeconds > 10 || roundSeconds < 1) return;
    if (lastRoundTickRef.current === roundSeconds) return;
    lastRoundTickRef.current = roundSeconds;
    audio.tick(roundSeconds <= 5);
  }, [roundSeconds]);

  const goChimeRef = useRef(0);
  useEffect(() => {
    if (game.phase !== "round" || goChimeRef.current === game.round) return;
    goChimeRef.current = game.round;
    audio.roundGo();
  }, [game.phase, game.round]);

  const revealChimeRef = useRef(0);
  useEffect(() => {
    if (game.phase !== "reveal" || revealChimeRef.current === game.round) return;
    revealChimeRef.current = game.round;
    audio.reveal();
    const timer = window.setTimeout(() => audio.star(), 300);
    return () => window.clearTimeout(timer);
  }, [game.phase, game.round]);

  const completeChimeRef = useRef(false);
  useEffect(() => {
    if (game.phase !== "complete" || completeChimeRef.current) return;
    completeChimeRef.current = true;
    audio.fanfare();
  }, [game.phase]);

  const guesses = useMemo<RevealGuess[]>(() => {
    if (!game.reveal) return [];
    return game.reveal.submissions.map((submission) => ({
      team_id: submission.team_id,
      team: submission.team,
      lat: submission.lat ?? 0,
      lng: submission.lng ?? 0,
      distance_km: submission.distance_km,
      year: submission.year,
      submitted: submission.submitted,
      auto_submitted: submission.auto_submitted,
    }));
  }, [game.reveal]);

  const topClosest = useMemo(() => {
    if (!game.reveal) return [];
    return [...game.reveal.submissions]
      .filter((submission) => submission.submitted && typeof submission.distance_km === "number")
      .sort((a, b) => (a.distance_km ?? 0) - (b.distance_km ?? 0))
      .slice(0, 3);
  }, [game.reveal]);

  const revealRemaining = game.revealEndsAt ? Math.max(0, game.revealEndsAt - now) : 0;
  const revealProgress = Math.max(0, Math.min(1, revealRemaining / (REVEAL_SECONDS * 1000)));
  const submitted = game.submittedCount;
  const active = game.activeTeams || TEAM_COUNT;
  const timerTone =
    roundRemaining !== null && roundRemaining <= 5000
      ? " is-danger"
      : roundRemaining !== null && roundRemaining <= 10000
        ? " is-warn"
        : "";

  return (
    <div className={cn("stage-view dark flex h-dvh min-h-[560px] flex-col overflow-hidden bg-background text-foreground", `stage-phase-${game.phase}`)}>
      <header className="stage-top flex h-[4.5rem] flex-none items-center gap-4 border-b border-border/80 bg-card/50 px-5 backdrop-blur-sm xl:gap-5 xl:px-10">
        <Logo to="/stage" tone="inverse" />
        <Badge
          variant="outline"
          className="stage-badge h-6 gap-1.5 border-border/80 bg-background/40 px-2 font-data text-[9px] uppercase tracking-[0.14em] text-muted-foreground"
        >
          <Radio className="size-3 text-primary" aria-hidden="true" />
          Venue stage
        </Badge>
        <Separator orientation="vertical" className="hidden h-7 xl:block" />
        {game.title ? (
          <span className="stage-session max-w-[28vw] truncate font-data text-[11px] tracking-[0.03em] text-muted-foreground">
            {game.title}
            <span className="stage-session-sep mx-2 text-border" aria-hidden="true">
              /
            </span>
            {game.budget ?? 0} CTF
          </span>
        ) : null}
        <span className="spacer flex-1" />
        <MuteButton compact />
        <ConnectionBadge status={game.status} />
        <Button
          variant="ghost"
          size="sm"
          className="stage-exit gap-1.5 font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground"
          onClick={onLogout}
        >
          Sign out
        </Button>
      </header>

      {game.phase === "lobby" || game.phase === "voided" ? (
        <StageLobby game={game} />
      ) : game.phase === "countdown" ? (
        <section className="stage-countdown flex min-h-0 flex-1 items-center px-[6vw] py-8">
          <div className="stage-countdown-inner w-full max-w-[1660px]">
            <span className="stage-label flex items-center gap-2 font-data text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
              <Star className="size-3.5 text-gold" aria-hidden="true" />
              Next session
            </span>
            <h1 className="mt-3 max-w-[22ch] text-balance font-display text-[clamp(54px,5.8vw,96px)] leading-[0.95] tracking-[-0.03em]">
              {game.title ?? "AlgeriaGuessr"}
            </h1>
            <div className="stage-countdown-meta mt-4 flex flex-wrap items-center gap-3 font-data text-xs uppercase tracking-[0.12em] text-muted-foreground">
              <span>{game.budget ?? 0} CTF points</span>
              <span className="text-border" aria-hidden="true">/</span>
              <span>{game.totalRounds} {game.totalRounds === 1 ? "round" : "rounds"}</span>
            </div>
            <div
              className={cn(
                "stage-countdown-number mt-5 font-data text-[clamp(180px,34vh,380px)] leading-[0.78] tracking-[-0.09em] tabular-nums",
                (seconds ?? 10) <= 3 ? "is-urgent text-primary" : "text-foreground",
              )}
            >
              {seconds !== null ? (seconds > 0 ? seconds : "GO") : 10}
            </div>
            <div className="stage-countdown-rule mt-3 h-px bg-border" aria-hidden="true" />
            <p className="stage-caption mt-4 text-[clamp(18px,1.6vw,24px)] leading-snug text-muted-foreground">
              One photo unlocks for all sixteen teams at the same instant.
            </p>
          </div>
        </section>
      ) : game.phase === "round" ? (
        <section className="stage-round grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(400px,30vw,560px)]">
          <div className="stage-round-media relative min-h-0 overflow-hidden bg-background">
            {game.imageUrl ? (
              <img src={game.imageUrl} alt="Current round" className="absolute inset-0 h-full w-full object-contain" />
            ) : (
              <div className="stage-media-placeholder flex h-full flex-col items-center justify-center gap-4 text-muted-foreground">
                <Spinner className="size-7 text-gold" />
                <span className="font-data text-sm uppercase tracking-[0.12em]">Decrypting photo</span>
              </div>
            )}
          </div>

          <aside className="stage-round-rail flex min-h-0 flex-col border-l border-border/80 bg-background px-8 py-[4vh] xl:px-10">
            <span className="stage-label max-w-full truncate font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {game.title}
            </span>
            <h2 className="stage-round-title mt-1.5 font-display text-[clamp(44px,3.8vw,66px)] leading-[0.9] tracking-[-0.03em]">
              Round {game.round}
              <span className="stage-round-total font-data text-[17px] tracking-normal text-muted-foreground">
                {" "}/ {game.totalRounds}
              </span>
            </h2>
            <Badge
              variant="outline"
              className={cn(
                "stage-multiplier mt-3 h-7 self-start px-2 font-data text-[12px] tabular-nums",
                isGoldMultiplier(game.multiplier)
                  ? "is-gold border-gold/40 bg-gold/10 text-gold"
                  : "border-border bg-card text-muted-foreground",
              )}
            >
              {formatMultiplier(game.multiplier)}
            </Badge>

            <div className={cn("stage-timer my-auto font-data text-[clamp(88px,8vw,140px)] leading-[0.8] tracking-[-0.06em] tabular-nums", timerTone === " is-warn" && "is-warn text-warning", timerTone === " is-danger" && "is-danger animate-pulse text-destructive")}>
              {roundSeconds !== null ? formatTimer(roundRemaining ?? 0) : "—:—"}
            </div>

            <div className="stage-progress-block flex-none border-t border-border/80 pt-4">
              <div className="stage-progress-count font-data text-[clamp(20px,1.7vw,26px)] tracking-[-0.01em]">
                <strong className="text-[1.5em] font-medium tabular-nums text-foreground">{submitted}</strong> / {active} teams submitted
              </div>
              <div className="relative mt-3.5">
                <Progress
                  value={(submitted / Math.max(1, active)) * 100}
                  className="stage-progress-track h-3 bg-secondary [&_[data-slot=progress-indicator]]:bg-primary"
                  aria-hidden="true"
                />
                <div
                  aria-hidden="true"
                  className="pointer-events-none absolute inset-0 grid grid-cols-[repeat(16,minmax(0,1fr))] overflow-hidden rounded-full"
                >
                  {Array.from({ length: TEAM_COUNT }, (_, index) => (
                    <span
                      key={index}
                      className={cn(
                        "border-r border-muted-foreground/25 last:border-r-0",
                        index < submitted && "bg-primary/25",
                      )}
                    />
                  ))}
                </div>
              </div>
            </div>

            {game.paused ? (
              <div className="stage-paused mt-5 border-l-2 border-gold pl-3 font-data text-[11px] uppercase tracking-[0.1em] text-warning">
                Paused by organizers
              </div>
            ) : null}
          </aside>
        </section>
      ) : game.phase === "reveal" && game.reveal ? (
        <section className="stage-reveal grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_clamp(400px,30vw,560px)]">
          <div className="stage-reveal-map flex min-h-0 flex-col bg-background">
            <div className="relative min-h-0 flex-1 p-4">
              <RevealMap
                truth={game.reveal.truth}
                guesses={guesses}
                youTeamId={null}
                className="stage-map h-full w-full"
              />
            </div>
            <div className="stage-truth-band flex flex-none items-center gap-6 border-t border-border/80 bg-card px-8 py-5 text-card-foreground">
              <span className="stage-truth-star grid size-11 shrink-0 place-items-center rounded-xl bg-gold/10 text-gold" aria-hidden="true">
                <Star className="size-6 fill-gold" />
              </span>
              <div className="stage-truth-copy min-w-0 flex-1">
                <span className="stage-label font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  Truth / round {game.reveal.round}
                </span>
                <h2 className="stage-truth-place mt-1 truncate font-display text-[clamp(32px,3vw,50px)] leading-none tracking-[-0.02em]">
                  {game.reveal.truth.place_name}
                </h2>
              </div>
              <div className="stage-truth-year shrink-0 font-data text-[clamp(52px,5vw,82px)] leading-[0.8] tracking-[-0.04em] tabular-nums text-gold">
                {formatYear(game.reveal.truth.year)}
              </div>
            </div>
          </div>

          <aside className="stage-reveal-side flex min-h-0 flex-col border-l border-border/80 bg-background px-7 py-[3vh] xl:px-9">
            <div className="stage-top3 flex-none">
              <div className="stage-side-head flex items-baseline justify-between gap-4 border-b border-border/80 pb-2.5">
                <span className="stage-label font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  Closest pins
                </span>
                <span className="stage-side-meta font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                  Round {game.reveal.round}
                </span>
              </div>
              <Table className="mt-1">
                <TableHeader>
                  <TableRow className="border-border/60 hover:bg-transparent">
                    <TableHead className="h-7 w-10 pl-0 text-[9px]">#</TableHead>
                    <TableHead className="h-7 text-[9px]">Team</TableHead>
                    <TableHead className="h-7 pr-0 text-right text-[9px]">Distance</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {topClosest.map((submission, index) => (
                    <TableRow key={submission.team_id} className={cn("stage-top3-row border-border/60", `place-${index + 1}`)}>
                      <TableCell className="stage-top3-rank py-2.5 pl-0 font-data text-[11px] tabular-nums text-muted-foreground">
                        {String(index + 1).padStart(2, "0")}
                      </TableCell>
                      <TableCell className="stage-top3-team truncate py-2.5 text-[clamp(16px,1.4vw,26px)] font-medium">
                        {submission.team}
                      </TableCell>
                      <TableCell className="stage-top3-distance py-2.5 pr-0 text-right font-data text-[clamp(14px,1.2vw,22px)] tabular-nums text-muted-foreground">
                        {formatDistance(submission.distance_km ?? 0)}
                      </TableCell>
                    </TableRow>
                  ))}
                  {topClosest.length === 0 ? (
                    <TableRow className="hover:bg-transparent">
                      <TableCell colSpan={3} className="py-4 text-center text-sm text-muted-foreground">
                        No submitted pins this round.
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </div>

            <div className="stage-reveal-leaderboard mt-5 min-h-0 flex-1 overflow-hidden">
              <div className="stage-side-head flex items-baseline justify-between gap-4 border-b border-border/80 pb-2.5">
                <span className="stage-label font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                  Global standings
                </span>
                <span className="stage-side-meta font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                  CTF
                </span>
              </div>
              {game.reveal.leaderboard.slice(0, 9).map((row) => (
                <div
                  key={row.team_id}
                  className={cn(
                    "stage-lb-row grid grid-cols-[2.5rem_minmax(0,1fr)_auto_auto] items-baseline gap-3 border-b border-border/50 py-1.5",
                    row.rank <= 3 && "is-top3",
                  )}
                >
                  <span className={cn("stage-lb-rank font-data text-[11px] tabular-nums text-muted-foreground", row.rank <= 3 && "text-gold")}>
                    {String(row.rank).padStart(2, "0")}
                  </span>
                  <span className={cn("stage-lb-name truncate text-[clamp(15px,1.25vw,24px)] font-medium", row.rank <= 3 && "font-semibold")}>
                    {row.team}
                  </span>
                  <span className="stage-lb-points font-data text-[clamp(15px,1.25vw,24px)] tabular-nums">
                    {formatPoints(row.ctf_points)}
                  </span>
                  {row.last_round_delta != null && row.last_round_delta !== 0 ? (
                    <span className="stage-lb-delta font-data text-[11px] tabular-nums text-muted-foreground">
                      +{formatPoints(row.last_round_delta)}
                    </span>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="stage-reveal-progress mt-3 h-0.5 flex-none overflow-hidden bg-secondary" aria-hidden="true">
              <span className="block h-full bg-gold transition-[width] duration-200" style={{ width: `${revealProgress * 100}%` }} />
            </div>
          </aside>
        </section>
      ) : game.phase === "complete" && game.summary ? (
        <section className="stage-complete min-h-0 flex-1 overflow-auto bg-background px-[5vw] py-[3.5vh]">
          <header className="stage-complete-head border-b border-border pb-4">
            <span className="stage-label flex items-center gap-2 font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              <Trophy className="size-3.5 text-gold" aria-hidden="true" />
              Session complete
            </span>
            <h1 className="mt-2 max-w-[22ch] text-balance font-display text-[clamp(46px,4.5vw,88px)] leading-[0.95] tracking-[-0.03em]">
              {game.summary.title}
            </h1>
          </header>

          <div className="stage-podium my-6 grid grid-cols-3 items-end gap-8">
            {[game.summary.standings[1], game.summary.standings[0], game.summary.standings[2]].map((standing, index) => {
              if (!standing) {
                return <div key={`empty-${index}`} className="stage-podium-slot is-empty h-40 rounded-xl border border-dashed border-border/70" />;
              }
              const place = standing.rank;
              const Icon = place === 1 ? Crown : Medal;
              return (
                <div
                  key={standing.team_id}
                  className={cn(
                    "stage-podium-slot flex flex-col justify-end gap-2 rounded-xl border border-border/80 bg-card px-5 pb-5",
                    place === 1 && "place-1 min-h-[16rem] border-gold/50 ring-1 ring-gold/20",
                    place === 2 && "place-2 min-h-[13rem]",
                    place === 3 && "place-3 min-h-[11.5rem]",
                  )}
                >
                  <div className="flex items-center justify-between gap-3">
                    <Badge
                      variant="outline"
                      className={cn(
                        "h-6 gap-1 px-2 font-data text-[9px] uppercase tracking-[0.08em]",
                        place === 1
                          ? "border-gold/40 bg-gold/10 text-gold"
                          : "border-border bg-background/40 text-muted-foreground",
                      )}
                    >
                      <Icon className="size-3" aria-hidden="true" />
                      {place === 1 ? "Champion" : place === 2 ? "Second" : "Third"}
                    </Badge>
                    <span className={cn("stage-podium-rank font-display text-[clamp(64px,6vw,110px)] leading-[0.7] tracking-[-0.06em] text-muted-foreground/40", place === 1 && "text-gold")}>
                      {place}
                    </span>
                  </div>
                  <strong className={cn("stage-podium-name truncate font-display text-[clamp(26px,2.3vw,42px)] font-normal leading-[1.05] tracking-[-0.02em]", place === 1 && "text-[clamp(31px,2.7vw,44px)]")}>
                    {standing.team}
                  </strong>
                  <span className="stage-podium-pts font-data text-[clamp(19px,1.7vw,27px)] tabular-nums text-muted-foreground">
                    {formatPoints(standing.session_score)}
                  </span>
                  <span className="stage-podium-ctf font-data text-[11px] uppercase tracking-[0.06em] text-gold">
                    +{standing.session_ctf_pts} CTF
                  </span>
                </div>
              );
            })}
          </div>

          <div className="stage-standings grid grid-cols-2 gap-x-14 border-t border-border/80">
            {[0, 1].map((column) => {
              const half = Math.ceil(game.summary!.standings.length / 2);
              const slice = column === 0 ? game.summary!.standings.slice(0, half) : game.summary!.standings.slice(half);
              return (
                <div key={column} className="stage-standings-col min-w-0">
                  {slice.map((standing) => (
                    <div
                      key={standing.team_id}
                      className={cn(
                        "stage-standing grid grid-cols-[2.75rem_minmax(0,1fr)_auto] items-baseline gap-4 border-b border-border/50 py-2",
                        standing.rank <= 3 && "is-top3",
                      )}
                    >
                      <span className={cn("stage-lb-rank font-data text-[12px] tabular-nums text-muted-foreground", standing.rank <= 3 && "text-gold")}>
                        {String(standing.rank).padStart(2, "0")}
                      </span>
                      <span className={cn("stage-lb-name truncate text-[clamp(18px,1.5vw,26px)] font-medium", standing.rank <= 3 && "font-semibold")}>
                        {standing.team}
                      </span>
                      <span className="stage-lb-points text-right font-data text-[clamp(18px,1.5vw,26px)] tabular-nums">
                        {formatPoints(standing.total_ctf_pts)}{" "}
                        <span className="stage-points-denom text-[11px] text-muted-foreground">/ {TEAM_SCORE_CAP}</span>
                      </span>
                    </div>
                  ))}
                </div>
              );
            })}
          </div>
        </section>
      ) : (
        <StageLobby game={game} />
      )}

      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}

function StageLobby({ game }: { game: ReturnType<typeof useLiveGame> }) {
  const rows = game.leaderboard.length ? game.leaderboard : [];
  const sessions = game.lobby?.sessions ?? [];
  const featured =
    sessions.find((session) => ["LOBBY", "COUNTDOWN", "ROUND_ACTIVE", "PAUSED", "ROUND_REVEAL"].includes(session.status)) ??
    sessions[0] ??
    null;

  return (
    <section className="stage-lobby grid min-h-0 flex-1 grid-cols-[minmax(0,1.55fr)_minmax(400px,0.85fr)]">
      <div className="stage-lobby-main flex min-w-0 flex-col justify-center px-[6vw] py-[4vh]">
        <span className="stage-eyebrow flex items-center gap-2 font-data text-[11px] uppercase tracking-[0.18em] text-muted-foreground">
          <MapPin className="size-3.5 text-primary" aria-hidden="true" />
          AlphaCTF 2026 / ESI-SBA
        </span>
        <h1 className="stage-lobby-title mt-3 font-display text-[clamp(84px,8.5vw,150px)] leading-[0.82] tracking-[-0.055em]">
          Algeria<span className="text-gold">Guessr</span>
        </h1>
        <p className="stage-tagline mt-5 max-w-[780px] text-[clamp(20px,1.8vw,30px)] leading-[1.28] text-muted-foreground">
          One Algerian photo. Sixteen teams. A pin and a year.
        </p>

        {featured ? (
          <div className="stage-featured mt-9 max-w-[720px] border-t border-border/80 pt-3.5">
            <span className="stage-label font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
              {featured.status === "LOBBY" ? "Up next" : "On stage"}
            </span>
            <strong className="mt-1 block truncate font-display text-[clamp(30px,2.6vw,42px)] font-normal leading-[1.05] tracking-[-0.02em]">
              {featured.title}
            </strong>
            <span className="stage-featured-meta mt-1 block font-data text-[12px] tracking-[0.05em] text-muted-foreground">
              {featured.ctf_budget} CTF points
              <span aria-hidden="true"> / </span>
              {featured.round_count} {featured.round_count === 1 ? "round" : "rounds"}
            </span>
          </div>
        ) : (
          <div className="stage-featured mt-9 max-w-[720px] border-t border-border/80 pt-3.5">
            <span className="stage-label font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">Up next</span>
            <strong className="mt-1 block font-display text-[clamp(30px,2.6vw,42px)] font-normal leading-[1.05] tracking-[-0.02em]">
              Waiting for the first session
            </strong>
            <span className="stage-featured-meta mt-1 block font-data text-[12px] tracking-[0.05em] text-muted-foreground">
              The schedule is published by the organizers.
            </span>
          </div>
        )}

        <div className="stage-lobby-meta mt-10 flex flex-wrap gap-12 border-t border-border/80 pt-4">
          <div>
            <span className="stage-meta-value block font-data text-[clamp(38px,3.4vw,58px)] leading-[0.9] tracking-[-0.05em] tabular-nums">
              {rows.length || TEAM_COUNT}
            </span>
            <span className="stage-meta-label mt-2 block font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
              teams on the board
            </span>
          </div>
          <div>
            <span className="stage-meta-value block font-data text-[clamp(38px,3.4vw,58px)] leading-[0.9] tracking-[-0.05em] tabular-nums">
              {game.lobby?.sessions.length ?? 0}
            </span>
            <span className="stage-meta-label mt-2 block font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
              sessions scheduled
            </span>
          </div>
          <div>
            <span className="stage-meta-value block font-data text-[clamp(38px,3.4vw,58px)] leading-[0.9] tracking-[-0.05em] tabular-nums">
              {TEAM_SCORE_CAP}
            </span>
            <span className="stage-meta-label mt-2 block font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
              CTF points
            </span>
          </div>
        </div>
      </div>

      <aside className="stage-lobby-board flex min-h-0 flex-col justify-center overflow-hidden border-l border-border/80 py-[3vh] pl-8 pr-[4vw]">
        <div className="stage-board-head flex items-baseline justify-between gap-4 border-b border-border/80 pb-2.5">
          <span className="stage-label flex items-center gap-2 font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
            <Trophy className="size-3 text-gold" aria-hidden="true" />
            Global leaderboard
          </span>
          <span className="stage-side-meta font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
            Cumulative CTF
          </span>
        </div>
        {rows.length === 0 ? (
          <p className="stage-caption mt-4 text-[clamp(16px,1.3vw,20px)] text-muted-foreground">
            Waiting for the first session to start.
          </p>
        ) : (
          <Table>
            <TableHeader>
              <TableRow className="border-border/60 hover:bg-transparent">
                <TableHead className="h-7 w-12 pl-0 text-[9px]">#</TableHead>
                <TableHead className="h-7 text-[9px]">Team</TableHead>
                <TableHead className="h-7 pr-0 text-right text-[9px]">CTF</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {rows.slice(0, 16).map((row) => (
                <TableRow
                  key={row.team_id}
                  className={cn(
                    "stage-lb-row border-border/50",
                    row.rank <= 3 && "is-top3",
                  )}
                >
                  <TableCell className={cn("stage-lb-rank py-1 pl-0 font-data text-[12px] tabular-nums text-muted-foreground", row.rank <= 3 && "text-gold")}>
                    {String(row.rank).padStart(2, "0")}
                  </TableCell>
                  <TableCell className={cn("stage-lb-name py-1 text-[clamp(16px,min(1.9vw,2.6vh),30px)] font-medium leading-tight", row.rank <= 3 && "font-semibold")}>
                    {row.team}
                  </TableCell>
                  <TableCell className="stage-lb-points py-1 pr-0 text-right font-data text-[clamp(16px,min(1.9vw,2.6vh),30px)] leading-tight tabular-nums">
                    {formatPoints(row.ctf_points)}
                  </TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        )}
      </aside>
    </section>
  );
}
