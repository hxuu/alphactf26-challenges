import { useMemo } from "react";
import { useNow } from "../components/hooks";
import { RefreshCw } from "lucide-react";
import { TEAM_SCORE_CAP } from "../contracts/constants";
import type { LeaderboardRow, SessionCard, SessionState } from "../contracts/protocol";
import type { LiveGame } from "../net/useLiveGame";
import { formatPoints } from "../net/format";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Progress } from "@/components/ui/progress";
import { LeaderboardTable } from "./LeaderboardTable";
import { PilotSeatCard } from "./PilotSeatCard";
import { SessionSchedule } from "./SessionSchedule";
import { SessionStatusPill } from "../components/StatusPill";
import { cn } from "@/lib/utils";

interface LobbyScreenProps {
  game: LiveGame;
  teamId: string;
  points: number;
  rank?: number;
  busy: boolean;
  onHandOff: () => void;
  onTakeOver: () => void;
}

const LIVE_STATES: SessionState[] = ["COUNTDOWN", "ROUND_ACTIVE", "PAUSED", "ROUND_REVEAL"];

export function LobbyScreen({ game, teamId, points, rank, busy, onHandOff, onTakeOver }: LobbyScreenProps) {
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
  const banner = game.phase === "voided" || lostConnection;

  return (
    <main
      className="player-body lobby-body mx-auto w-full max-w-[1440px] px-5 py-6 lg:flex lg:h-[calc(100svh-3.5rem)] lg:flex-col lg:overflow-hidden lg:px-8 lg:py-8"
      data-testid="lobby-screen"
    >
      {game.phase === "voided" ? (
        <div className="lobby-banner mb-5 flex flex-wrap items-center gap-x-3 gap-y-1 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-sm">
          <Badge variant="destructive" className="font-data text-[10px] tracking-[0.04em]">
            Voided
          </Badge>
          <strong className="font-medium text-destructive">Session voided</strong>
          <span className="text-muted-foreground">{game.voidReason || "Scores will not count."}</span>
        </div>
      ) : null}

      {lostConnection ? (
        <div className="lobby-banner mb-5 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-lg border border-warning/30 bg-gold-soft px-3 py-2 text-sm">
          <Badge variant="outline" className="border-warning/35 bg-card font-data text-[10px] text-warning">
            {game.status === "offline" ? "Offline" : "Reconnecting"}
          </Badge>
          <Button variant="outline" size="xs" className="ml-auto gap-1.5" onClick={game.reconnect}>
            <RefreshCw className="size-3" aria-hidden="true" />
            Retry now
          </Button>
        </div>
      ) : null}

      <div
        className={cn(
          "grid gap-8 lg:min-h-0 lg:flex-1 lg:grid-cols-[minmax(0,1.55fr)_minmax(360px,1fr)] lg:gap-10",
          banner && "mt-1",
        )}
      >
        <section className="flex min-h-0 min-w-0 flex-col">
          <header className="lobby-head flex flex-1 flex-col justify-center pb-10 animate-enter">
            <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
              <span className="inline-flex items-center gap-2">
                <span
                  className={cn(
                    "live-dot size-1.5 rounded-full",
                    active ? "is-live animate-pulse bg-primary" : "bg-muted-foreground/50",
                  )}
                  aria-hidden="true"
                />
                {featured ? <SessionStatusPill state={featured.status} /> : null}
              </span>
              <span className="text-border" aria-hidden="true">
                /
              </span>
              <span className="font-data text-[11px] text-muted-foreground">
                {featured ? `${featured.round_count} ${featured.round_count === 1 ? "round" : "rounds"}` : "No session"}
              </span>
              <span className="text-border" aria-hidden="true">
                /
              </span>
              <span className="font-data text-[11px] text-muted-foreground">
                {featured ? `${featured.ctf_budget} CTF` : "No budget"}
              </span>
            </div>

            <h1 className="mt-4 max-w-[22ch] text-balance font-display text-5xl leading-[0.94] tracking-[-0.04em] sm:text-6xl lg:text-7xl">
              {!lobbyReady ? "Joining…" : featured ? featured.title : "No session yet."}
            </h1>
          </header>

          <section className="flex max-h-[42vh] min-h-0 flex-none flex-col animate-enter stagger-1">
            <div className="flex flex-none items-baseline justify-between border-b border-border pb-2">
              <h2 className="font-display text-xl leading-none">Schedule</h2>
              <span className="font-data text-[10px] tracking-[0.02em] text-muted-foreground">
                {sessions.length > 0
                  ? `${sessions.length} ${sessions.length === 1 ? "session" : "sessions"}`
                  : "Pending"}
              </span>
            </div>
            <SessionSchedule sessions={sessions} activeSessionId={scheduleActiveId} />
          </section>

          <div className="mt-4 flex-none animate-enter stagger-2">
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
        </section>

        <aside className="flex min-h-0 min-w-0 flex-col gap-7 lg:overflow-hidden lg:border-l lg:border-border/70 lg:pl-8">
          <section className="lobby-score session-score-card animate-enter border-t-2 border-primary pt-4">
            <div className="flex items-end justify-between gap-4">
              <div>
                <span className="font-data text-[10px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                  CTF score
                </span>
                <div className="mt-1.5 flex items-baseline gap-1.5">
                  <span className="font-data text-[4.5rem] leading-[0.82] tracking-[-0.06em] tabular-nums text-foreground">
                    {formatPoints(points)}
                  </span>
                  <span className="font-data text-[11px] text-muted-foreground">/ {TEAM_SCORE_CAP}</span>
                </div>
              </div>
              <div className="pb-0.5 text-right">
                <span className="font-data text-[10px] font-medium tracking-[0.14em] text-muted-foreground uppercase">
                  Rank
                </span>
                <div className="lobby-rank font-display text-5xl leading-none tracking-[-0.03em]">
                  {typeof yourRank === "number" ? `#${String(yourRank).padStart(2, "0")}` : "—"}
                </div>
              </div>
            </div>
            <Progress
              value={(cappedScore / TEAM_SCORE_CAP) * 100}
              className="mt-4 h-1 bg-primary/10 [&_[data-slot=progress-indicator]]:bg-primary"
            />
          </section>

          <section className="lobby-board animate-enter stagger-2 flex min-h-0 flex-col">
            <div className="flex items-baseline justify-between border-b border-border pb-2">
              <h2 className="font-display text-xl leading-none">Leaderboard</h2>
              <span className="lobby-board-rank font-data text-[10px] tracking-[0.02em] text-muted-foreground">
                {typeof yourRank === "number" ? `You / #${yourRank}` : "16 teams"}
              </span>
            </div>
            <div className="min-h-0 flex-1 overflow-y-auto">
              <LeaderboardTable
                rows={leaderboard}
                yourTeamId={teamId}
                emptyLabel="No scores yet"
              />
            </div>
          </section>
        </aside>
      </div>
    </main>
  );
}
