import { useMemo } from "react";
import { useNow } from "../components/hooks";
import { CalendarDays, RadioTower, RefreshCw, Trophy, Users } from "lucide-react";
import { TEAM_COUNT, TEAM_SCORE_CAP } from "../contracts/constants";
import type { LeaderboardRow, SessionCard, SessionState } from "../contracts/protocol";
import type { LiveGame } from "../net/useLiveGame";
import { formatPoints } from "../net/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { LeaderboardTable } from "./LeaderboardTable";
import { PilotSeatCard } from "./PilotSeatCard";
import { SessionSchedule } from "./SessionSchedule";
import { SessionStatusPill } from "../components/StatusPill";
import { cn } from "@/lib/utils";

interface LobbyScreenProps {
  game: LiveGame;
  teamName: string;
  teamId: string;
  points: number;
  rank?: number;
  busy: boolean;
  onHandOff: () => void;
  onTakeOver: () => void;
}

const LIVE_STATES: SessionState[] = ["COUNTDOWN", "ROUND_ACTIVE", "PAUSED", "ROUND_REVEAL"];

function stateWord(status: SessionState): string {
  switch (status) {
    case "LOBBY":
      return "Lobby open";
    case "COUNTDOWN":
      return "Starting";
    case "ROUND_ACTIVE":
      return "Live";
    case "PAUSED":
      return "Paused";
    case "ROUND_REVEAL":
      return "Reveal";
    case "SESSION_COMPLETE":
      return "Complete";
    case "VOIDED":
      return "Voided";
    default:
      return "Draft";
  }
}

export function LobbyScreen({ game, teamName, teamId, points, rank, busy, onHandOff, onTakeOver }: LobbyScreenProps) {
  useNow(500);
  const sessions: SessionCard[] = game.lobby?.sessions ?? [];
  const leaderboard: LeaderboardRow[] = game.leaderboard;
  const yourRow = leaderboard.find((row) => row.team_id === teamId);
  const activeSessionId = game.lobby?.active_session_id;
  const featured = useMemo(
    () =>
      sessions.find((session) => LIVE_STATES.includes(session.status)) ??
      sessions.find(
        (session) =>
          session.id === activeSessionId && session.status !== "SESSION_COMPLETE" && session.status !== "VOIDED",
      ) ??
      sessions.find((session) => session.status === "LOBBY") ??
      sessions.find((session) => session.status === "DRAFT") ??
      sessions[0] ??
      null,
    [sessions, activeSessionId],
  );
  const active = sessions.some((session) => LIVE_STATES.includes(session.status));
  const lobbyReady = game.lobby !== null;
  const yourRank = rank ?? yourRow?.rank;
  const lostConnection = game.status === "offline" || game.status === "reconnecting" || game.status === "closed";
  const scheduleActiveId = activeSessionId ?? sessions.find((session) => session.status === "LOBBY")?.id;
  const cappedScore = Math.max(0, Math.min(points, TEAM_SCORE_CAP));

  return (
    <main className="player-body lobby-body mx-auto w-full max-w-[1500px] px-5 py-7 lg:px-8 lg:py-9" data-testid="lobby-screen">
      <div className="space-y-3">
        {game.phase === "voided" ? (
          <div className="lobby-banner flex flex-wrap items-center gap-x-3 gap-y-1 rounded-xl border border-destructive/25 bg-destructive/5 px-4 py-3 text-sm">
            <Badge variant="destructive" className="font-data text-[10px] uppercase tracking-[0.08em]">
              Voided
            </Badge>
            <strong className="font-medium text-destructive">Session voided by organizers.</strong>
            <span className="text-muted-foreground">{game.voidReason || "Scores for this session will not count."}</span>
          </div>
        ) : null}

        {lostConnection ? (
          <div className="lobby-banner flex flex-wrap items-center gap-x-3 gap-y-2 rounded-xl border border-warning/30 bg-gold-soft px-4 py-3 text-sm">
            <Badge variant="outline" className="border-warning/35 bg-card font-data text-[10px] uppercase tracking-[0.08em] text-warning">
              Reconnecting
            </Badge>
            <strong className="font-medium text-warning">
              {game.status === "offline" ? "You are offline." : "Reconnecting to the live engine."}
            </strong>
            <span className="text-muted-foreground">The lobby resumes automatically. No guesses are lost.</span>
            <Button variant="outline" size="xs" className="ml-auto gap-1.5" onClick={game.reconnect}>
              <RefreshCw className="size-3" aria-hidden="true" />
              Retry now
            </Button>
          </div>
        ) : null}
      </div>

      <div className="mt-7 grid grid-cols-12 gap-5 lg:mt-9 lg:gap-6">
        <div className="col-span-12 flex flex-col gap-5 xl:col-span-7 xl:gap-6">
          <header className="lobby-head animate-enter">
            <div className="lobby-kicker mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
              <span className="font-data text-[10px] font-medium uppercase tracking-[0.18em] text-muted-foreground">
                Free-for-all / Algeria
              </span>
              <span className="lobby-live inline-flex items-center gap-1.5 rounded-md border border-border/80 bg-card px-2 py-1 font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                <span className={cn("live-dot size-1.5 rounded-full", active ? "is-live animate-pulse bg-primary" : "bg-muted-foreground/50")} aria-hidden="true" />
                {active ? "Leaderboard live" : "Waiting for organizers"}
              </span>
            </div>

            <div className="flex flex-wrap items-center gap-2.5">
              {featured ? <SessionStatusPill state={featured.status} /> : null}
              <span className="font-data text-[10px] uppercase tracking-[0.14em] text-muted-foreground">
                {featured ? `${featured.round_count} ${featured.round_count === 1 ? "round" : "rounds"}` : "No session published"}
              </span>
            </div>

            <h1 className="mt-3 max-w-[24ch] text-balance font-display text-5xl leading-[0.96] tracking-[-0.035em] sm:text-6xl lg:text-[4.5rem]">
              {!lobbyReady ? "Joining the lobby." : featured ? featured.title : "Waiting for the first session."}
            </h1>

            <p className="lobby-deck mt-4 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-sm text-muted-foreground">
              {!lobbyReady ? (
                "Connecting to the live engine and loading the session schedule."
              ) : featured ? (
                <>
                  <span className="font-data text-[11px] uppercase tracking-[0.08em] text-foreground">
                    {stateWord(featured.status)}
                  </span>
                  <span className="lobby-deck-rule h-3 w-px bg-border" aria-hidden="true" />
                  <span className="font-data text-[11px] uppercase tracking-[0.08em]">
                    {featured.ctf_budget} CTF points
                  </span>
                  <span className="lobby-deck-rule h-3 w-px bg-border" aria-hidden="true" />
                  <span className="font-data text-[11px] uppercase tracking-[0.08em]">
                    {teamName} is seated
                  </span>
                </>
              ) : (
                "The schedule appears when the next session is published. Stay on this screen; the round starts for every team at once."
              )}
            </p>
          </header>

          <div className="animate-enter stagger-1">
            <SessionSchedule sessions={sessions} activeSessionId={scheduleActiveId} />
          </div>

          <div className="animate-enter stagger-2">
            <PilotSeatCard
              isPilot={game.isPilot}
              seat={game.seat}
              now={game.now()}
              sessionActive={Boolean(game.lobby?.active_session_id)}
              busy={busy}
              onHandOff={onHandOff}
              onTakeOver={onTakeOver}
            />
          </div>

          <p className="lobby-byline flex items-center gap-2 font-data text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            <Users className="size-3" aria-hidden="true" />
            One photo, sixteen teams, a pin and a year.
          </p>
        </div>

        <aside className="col-span-12 flex flex-col gap-5 xl:col-span-5 xl:gap-6">
          <Card className="lobby-score session-score-card animate-enter stagger-2 gap-0 overflow-hidden border-primary/20 pt-0 shadow-card">
            <div className="h-1 w-full bg-primary" aria-hidden="true" />
            <CardContent className="flex flex-col gap-4 px-5 pb-5 pt-5">
              <div className="flex items-start justify-between gap-4">
                <div>
                  <span className="font-data text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                    Your CTF score
                  </span>
                  <div className="mt-2 flex items-baseline gap-1.5">
                    <span className="font-data text-5xl font-normal leading-none tracking-[-0.05em] tabular-nums text-foreground">
                      {formatPoints(points)}
                    </span>
                    <span className="font-data text-xs text-muted-foreground">/ {TEAM_SCORE_CAP}</span>
                  </div>
                </div>
                <Badge
                  variant="outline"
                  className="gap-1.5 border-primary/25 bg-primary/5 px-2 py-1 font-data text-[10px] uppercase tracking-[0.06em] text-primary"
                >
                  <Trophy className="size-3" aria-hidden="true" />
                  {typeof yourRank === "number" ? `Rank ${yourRank}` : "Unranked"}
                </Badge>
              </div>

              <Progress
                value={(cappedScore / TEAM_SCORE_CAP) * 100}
                className="h-1.5 bg-primary/10 [&_[data-slot=progress-indicator]]:bg-primary"
              />
              <div className="flex items-center justify-between gap-3 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                <span>{TEAM_COUNT} teams ranked</span>
                <span>Converted from session budgets, capped at 500</span>
              </div>
            </CardContent>
          </Card>

          <Card className="lobby-board animate-enter stagger-3 min-h-[30rem] gap-0 overflow-hidden p-0">
            <CardHeader className="flex flex-row items-end justify-between gap-4 border-b border-border/70 px-5 py-4">
              <div className="space-y-1">
                <span className="section-kicker flex items-center gap-1.5 font-data text-[10px] font-medium uppercase tracking-[0.16em] text-muted-foreground">
                  <Trophy className="size-3 text-gold" aria-hidden="true" />
                  Global leaderboard
                </span>
                <CardTitle className="font-display text-2xl font-normal leading-none">Standings</CardTitle>
                <span className="block font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                  Cumulative CTF / every session
                </span>
              </div>
              <span className="lobby-board-rank shrink-0 rounded-md border border-border/80 bg-secondary/60 px-2 py-1 font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                {typeof yourRank === "number" ? `You / #${yourRank}` : `${TEAM_COUNT} teams`}
              </span>
            </CardHeader>
            <CardContent className="min-h-0 flex-1 p-0">
              <LeaderboardTable
                rows={leaderboard}
                yourTeamId={teamId}
                emptyLabel="The leaderboard appears as soon as the first session goes live."
              />
            </CardContent>
            <Separator />
            <div className="flex items-center gap-2 px-5 py-3 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
              <CalendarDays className="size-3" aria-hidden="true" />
              {sessions.length > 0 ? `${sessions.length} sessions scheduled` : "Schedule pending"}
              <span className="ml-auto inline-flex items-center gap-1.5">
                <RadioTower className={cn("size-3", active ? "text-primary" : "text-muted-foreground/60")} aria-hidden="true" />
                {active ? "Live now" : "Idle"}
              </span>
            </div>
          </Card>
        </aside>
      </div>
    </main>
  );
}
