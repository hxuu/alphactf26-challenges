import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { ArrowRight, LayoutDashboard, LogOut, PenLine, Presentation, ShieldCheck, Users } from "lucide-react";
import { LoginScreen } from "../components/LoginScreen";
import { Logo } from "../components/Logo";
import { ErrorBoundary } from "../components/ErrorBoundary";
import { ToastHost, useToasts } from "../components/Toasts";
import { useInterval, useSurfaceEnvironment } from "../components/hooks";
import { prefetchMap } from "../map/loader";
import { devLogin, logout, teamIdForQuickLogin } from "../net/auth";
import { useSession } from "../net/useSession";
import { useLiveGame, type LiveGame } from "../net/useLiveGame";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { CountdownScreen } from "./CountdownScreen";
import { HelpOverlay } from "./HelpOverlay";
import { LobbyScreen } from "./LobbyScreen";
import { RevealScreen } from "./RevealScreen";
import { RoundScreen } from "./RoundScreen";
import { SummaryScreen } from "./SummaryScreen";
import { PlayerTopBar } from "./TopBar";

function useTeamPoints(game: LiveGame, teamId: string): number {
  return useMemo(() => {
    if (game.summary) {
      const standing = game.summary.standings.find((row) => row.team_id === teamId);
      if (standing) return standing.total_ctf_pts;
    }
    const row = game.leaderboard.find((entry) => entry.team_id === teamId);
    if (row) return row.ctf_points;
    if (typeof game.lobby?.your_ctf_points === "number") return game.lobby.your_ctf_points;
    return 0;
  }, [game.summary, game.leaderboard, game.lobby, teamId]);
}

function errorTitle(code: string): string {
  switch (code) {
    case "offline":
      return "Not connected";
    case "round_voided":
      return "Round voided";
    case "duplicate":
      return "Already submitted";
    case "unknown_team":
      return "Team error";
    default:
      return "Server notice";
  }
}

function TeamGame({
  team,
  onLogout,
}: {
  team: { id: string; name: string };
  onLogout: () => void;
}) {
  useSurfaceEnvironment();
  const game = useLiveGame();
  const toasts = useToasts();
  const [helpOpen, setHelpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const pushedRef = useRef(0);
  const points = useTeamPoints(game, team.id);
  const rank = game.lobby?.your_rank;

  useEffect(() => {
    prefetchMap();
  }, []);

  useEffect(() => {
    const fresh = game.errors.filter((error) => error.id > pushedRef.current);
    if (fresh.length === 0) return;
    pushedRef.current = Math.max(...fresh.map((error) => error.id));
    for (const error of fresh) {
      toasts.push("error", errorTitle(error.code), error.message);
    }
  }, [game.errors, toasts]);

  useInterval(() => {
    if (game.phase === "lobby" && document.visibilityState === "visible") {
      void game.refreshLobby();
    }
  }, 30000);

  const handOff = useCallback(() => {
    setBusy(true);
    const ok = game.handOffPilot();
    if (ok) toasts.push("info", "Pilot seat released", "A teammate can take over immediately.");
    else toasts.push("error", "Hand off failed", "You are not the pilot or the connection is down.");
    window.setTimeout(() => setBusy(false), 600);
  }, [game, toasts]);

  const takeOver = useCallback(() => {
    setBusy(true);
    const ok = game.claimPilot();
    if (!ok) toasts.push("error", "Cannot take the seat", "Wait for the 15 s hold to finish, then try again.");
    window.setTimeout(() => setBusy(false), 900);
  }, [game, toasts]);

  const sessionLabel = game.title
    ? game.phase === "countdown"
      ? `${game.title} · starting`
      : game.phase === "complete"
        ? `${game.title} · complete`
        : game.phase === "reveal"
          ? `${game.title} · Round ${game.reveal?.round ?? game.round} reveal`
          : `${game.title} · Round ${game.round} / ${game.totalRounds || "—"}`
    : "Lobby";

  return (
    <div className="player-app flex min-h-dvh flex-col bg-background">
      <PlayerTopBar
        teamName={team.name}
        points={points}
        isPilot={game.isPilot}
        sessionLabel={sessionLabel}
        connection={game.status}
        onHelp={() => setHelpOpen(true)}
        onHandOff={handOff}
        onLogout={onLogout}
        handOffDisabled={busy || !game.sessionId}
      />

      <ErrorBoundary label="Player surface">
        {game.phase === "lobby" || game.phase === "voided" ? (
          <LobbyScreen
            game={game}
            teamName={team.name}
            teamId={team.id}
            points={points}
            rank={rank}
            busy={busy}
            onHandOff={handOff}
            onTakeOver={takeOver}
          />
        ) : game.phase === "countdown" ? (
          <CountdownScreen game={game} />
        ) : game.phase === "round" ? (
          <RoundScreen game={game} shortcutsBlocked={helpOpen} />
        ) : game.phase === "reveal" ? (
          <RevealScreen game={game} />
        ) : game.phase === "complete" ? (
          <SummaryScreen game={game} onBack={game.resetView} />
        ) : (
          <LobbyScreen
            game={game}
            teamName={team.name}
            teamId={team.id}
            points={points}
            rank={rank}
            busy={busy}
            onHandOff={handOff}
            onTakeOver={takeOver}
          />
        )}
      </ErrorBoundary>

      <HelpOverlay open={helpOpen} onClose={() => setHelpOpen(false)} />
      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}

export function PlayerApp() {
  const { me, loading, error, refresh } = useSession();
  const navigate = useNavigate();
  const [switchError, setSwitchError] = useState<string | null>(null);

  if (loading) {
    return (
      <div className="grid min-h-dvh place-items-center bg-background">
        <div className="flex items-center gap-3 text-muted-foreground">
          <Spinner className="size-5 text-primary" />
          <span className="font-data text-[10px] uppercase tracking-[0.16em]">Loading player</span>
        </div>
      </div>
    );
  }

  if (me?.authenticated && me.scope !== "team") {
    return (
      <div className="grid min-h-dvh bg-background lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
        <aside className="relative hidden flex-col justify-between overflow-hidden bg-foreground px-10 py-10 text-background lg:flex xl:px-14">
          <div className="flex items-center justify-between gap-4">
            <Logo tone="inverse" />
            <span className="font-data text-[10px] uppercase tracking-[0.12em] text-background/55">
              36.7538° N / 3.0588° E
            </span>
          </div>
          <div className="max-w-xl space-y-5">
            <span className="font-data text-[10px] uppercase tracking-[0.18em] text-background/50">Surface access</span>
            <h1 className="font-display text-6xl leading-[0.92] tracking-[-0.04em]">
              Signed in as <em>{me.scope}</em>.
            </h1>
            <p className="max-w-md text-sm leading-relaxed text-background/65">
              This browser session belongs to an organizer surface, not a player team. Switch to the surface this
              session was issued for, or sign out and enter a team token.
            </p>
          </div>
          <div className="flex flex-wrap gap-8 border-t border-background/15 pt-5 font-data text-[10px] uppercase tracking-[0.08em] text-background/50">
            <span>Player / team surfaces</span>
            <span>Auth / signed cookie</span>
            <span>16 teams</span>
          </div>
        </aside>

        <main className="flex items-center justify-center px-6 py-12">
          <Card className="w-full max-w-md animate-enter gap-0 overflow-hidden p-0 shadow-float">
            <CardHeader className="border-b border-border/70 px-6 py-5">
              <div className="mb-2 grid size-11 place-items-center rounded-xl bg-primary/10 text-primary">
                <ShieldCheck className="size-5" aria-hidden="true" />
              </div>
              <CardTitle className="font-display text-3xl font-normal leading-tight">Switch surface</CardTitle>
              <CardDescription>Sign out, or open the surface this session belongs to.</CardDescription>
            </CardHeader>
            <CardContent className="space-y-2.5 px-6 py-5">
              {me.scope === "admin" ? (
                <Button asChild className="w-full justify-between">
                  <Link to="/admin">
                    <span className="inline-flex items-center gap-2">
                      <LayoutDashboard className="size-4" aria-hidden="true" />
                      Open Admin Console
                    </span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
              {me.scope === "author" ? (
                <Button asChild className="w-full justify-between">
                  <Link to="/contribute">
                    <span className="inline-flex items-center gap-2">
                      <PenLine className="size-4" aria-hidden="true" />
                      Open Author Portal
                    </span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
              {me.scope === "stage" ? (
                <Button asChild className="w-full justify-between">
                  <Link to="/stage">
                    <span className="inline-flex items-center gap-2">
                      <Presentation className="size-4" aria-hidden="true" />
                      Open Stage View
                    </span>
                    <ArrowRight className="size-4" aria-hidden="true" />
                  </Link>
                </Button>
              ) : null}
              <Separator />
              <Button
                variant="outline"
                className="w-full gap-2"
                onClick={async () => {
                  await logout();
                  await refresh();
                }}
              >
                <LogOut className="size-4" aria-hidden="true" />
                Sign out
              </Button>
            </CardContent>
          </Card>
        </main>
      </div>
    );
  }

  if (me?.authenticated && me.scope === "team" && me.team) {
    return (
      <TeamGame
        team={{ id: me.team.id, name: me.team.name }}
        onLogout={async () => {
          await logout();
          await refresh();
        }}
      />
    );
  }

  return (
    <LoginScreen
      scope="team"
      mode={me?.mode}
      title="Team sign in"
      subtitle="Enter your team token to join the Free-For-All lobby."
      tokenLabel="Team Token"
      cta="Enter the lobby"
      onAuthed={refresh}
      foot={
        <>
          <Link to="/contribute">Author portal</Link>
          <Link to="/stage">Stage view</Link>
          <Link to="/admin">Admin</Link>
        </>
      }
    >
      {error ? (
        <p className="error-note mt-4 rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-xs text-destructive">
          {error}
        </p>
      ) : null}
      {me?.mode === "local" ? (
        <div className="quick-login mt-6 space-y-3.5 rounded-xl border border-border/80 bg-card p-4 shadow-card">
          <div className="flex items-center justify-between gap-3">
            <strong className="flex items-center gap-2 text-[13px] font-semibold">
              <Users className="size-3.5 text-primary" aria-hidden="true" />
              Local Dev Quick-Login
            </strong>
            <Badge variant="secondary" className="h-5 px-2 font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
              No passwords
            </Badge>
          </div>
          <Separator />
          <div className="quick-grid grid grid-cols-4 gap-1.5">
            {Array.from({ length: 16 }, (_, index) => index + 1).map((n) => (
              <Button
                key={n}
                type="button"
                variant="outline"
                size="xs"
                className="justify-center font-data text-[10px] tabular-nums"
                onClick={async () => {
                  setSwitchError(null);
                  try {
                    await devLogin("team", teamIdForQuickLogin(n));
                    await refresh();
                  } catch (err) {
                    setSwitchError(err instanceof Error ? err.message : "Quick login failed");
                  }
                }}
              >
                Team {String(n).padStart(2, "0")}
              </Button>
            ))}
          </div>
          <div className="quick-roles flex flex-wrap items-center gap-1">
            {(
              [
                ["admin", "Admin", "/admin", LayoutDashboard],
                ["author", "Author Portal", "/contribute", PenLine],
                ["stage", "Stage Projector", "/stage", Presentation],
              ] as const
            ).map(([role, label, to, Icon]) => (
              <Button
                key={role}
                type="button"
                variant="ghost"
                size="xs"
                className="gap-1.5 text-muted-foreground"
                onClick={async () => {
                  setSwitchError(null);
                  try {
                    await devLogin(role);
                    navigate(to);
                  } catch (err) {
                    setSwitchError(err instanceof Error ? err.message : "Quick login failed");
                  }
                }}
              >
                <Icon className="size-3" aria-hidden="true" />
                {label}
              </Button>
            ))}
          </div>
          {switchError ? (
            <p className="error-note rounded-lg border border-destructive/25 bg-destructive/5 px-3 py-2 text-xs text-destructive">
              {switchError}
            </p>
          ) : null}
        </div>
      ) : null}
    </LoginScreen>
  );
}
