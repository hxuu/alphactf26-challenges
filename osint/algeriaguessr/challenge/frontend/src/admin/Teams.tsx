import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Coins,
  History,
  MoreHorizontal,
  RefreshCw,
  ShieldCheck,
  ShieldOff,
  TriangleAlert,
  Trophy,
  Users,
} from "lucide-react";
import { api, ApiError, errorMessage } from "../net/api";
import { formatPoints, formatSignedDelta } from "../net/format";
import { Modal } from "../components/Modal";
import { ReasonDialog } from "../components/ReasonDialog";
import { ToastHost, useToasts } from "../components/Toasts";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardFooter, CardHeader } from "@/components/ui/card";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CardHeading, Dot, EmptyState, LoadingPanel, PageHeader } from "./components";
import type { LiveState, LiveTeam } from "./types";

interface LobbyRow {
  rank: number;
  team_id: string;
  team: string;
  ctf_points: number;
  total_game_score?: number;
  session_score?: number;
  last_round_delta?: number;
}

type TeamAction = "dq" | "undq" | "points" | "resync";

export function Teams() {
  const toasts = useToasts();
  const [live, setLive] = useState<LiveState | null>(null);
  const [leaderboard, setLeaderboard] = useState<LobbyRow[]>([]);
  const [scoreboard, setScoreboard] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [target, setTarget] = useState<LiveTeam | null>(null);
  const [action, setAction] = useState<TeamAction | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [pointsMode, setPointsMode] = useState<"set" | "delta">("delta");
  const [pointsValue, setPointsValue] = useState("");
  const [pointsReason, setPointsReason] = useState("");
  const [resyncOpen, setResyncOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    const results = await Promise.allSettled([
      api<LiveState>("/api/admin/live"),
      api<{ leaderboard?: LobbyRow[]; rows?: LobbyRow[] }>("/api/lobby"),
      api<Record<string, unknown>>("/api/admin/scoreboard"),
    ]);
    const [liveResult, lobbyResult, scoreboardResult] = results;
    if (liveResult.status === "fulfilled") setLive(liveResult.value);
    else setLive(null);
    if (lobbyResult.status === "fulfilled") {
      setLeaderboard(lobbyResult.value.leaderboard ?? lobbyResult.value.rows ?? []);
    } else {
      setLeaderboard([]);
    }
    if (scoreboardResult.status === "fulfilled") setScoreboard(scoreboardResult.value);
    if (liveResult.status === "rejected" && lobbyResult.status === "rejected") {
      setError("Could not load teams. The admin live endpoint is not available yet.");
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const effectiveLeaderboard = useMemo<LobbyRow[]>(() => {
    if (leaderboard.length > 0) return leaderboard;
    const pushes = (scoreboard?.last_pushes as Array<Record<string, unknown>> | undefined) ?? [];
    const latest = new Map<string, number>();
    for (const push of pushes) {
      const teamId = typeof push.team_id === "string" ? push.team_id : "";
      const points = Number(push.points);
      if (teamId && Number.isFinite(points)) latest.set(teamId, points);
    }
    return [...latest.entries()]
      .sort((a, b) => b[1] - a[1])
      .map(([teamId, points], index) => ({
        rank: index + 1,
        team_id: teamId,
        team: live?.teams.find((team) => team.team_id === teamId)?.team ?? teamId,
        ctf_points: points,
      }));
  }, [leaderboard, scoreboard, live]);

  const teams = useMemo(() => {
    const byId = new Map<string, LiveTeam>();
    for (const team of live?.teams ?? []) byId.set(team.team_id, team);
    for (const row of effectiveLeaderboard) {
      if (!byId.has(row.team_id)) {
        byId.set(row.team_id, {
          team_id: row.team_id,
          team: row.team,
          status: "ACTIVE",
          connected: false,
          seat: "vacant",
          has_draft: false,
          submitted: false,
          auto_submitted: false,
        });
      }
    }
    return [...byId.values()].sort((a, b) => {
      const rankA = effectiveLeaderboard.find((row) => row.team_id === a.team_id)?.rank ?? Number.MAX_SAFE_INTEGER;
      const rankB = effectiveLeaderboard.find((row) => row.team_id === b.team_id)?.rank ?? Number.MAX_SAFE_INTEGER;
      return rankA - rankB || a.team_id.localeCompare(b.team_id);
    });
  }, [live, effectiveLeaderboard]);

  const pointsById = useMemo(() => {
    const map = new Map<string, LobbyRow>();
    for (const row of effectiveLeaderboard) map.set(row.team_id, row);
    return map;
  }, [effectiveLeaderboard]);

  function openAction(team: LiveTeam, kind: TeamAction) {
    setTarget(team);
    setAction(kind);
    setActionError(null);
    setPointsMode("delta");
    setPointsValue("");
    setPointsReason("");
  }

  async function runAction(reason: string) {
    if (!target || !action) return;
    if (action === "points") {
      const value = Number(pointsValue);
      if (!Number.isFinite(value)) {
        setActionError("Enter a numeric point value.");
        return;
      }
      if (!reason.trim()) {
        setActionError("A reason is required for every adjustment.");
        return;
      }
    }
    setBusy(true);
    setActionError(null);
    try {
      if (action === "dq") {
        await api(`/api/admin/teams/${target.team_id}/dq`, { method: "POST", body: JSON.stringify({ reason }) });
        toasts.push("success", "Team disqualified", "Scoreboard pushes 0 while the internal score is preserved.");
      } else if (action === "undq") {
        await api(`/api/admin/teams/${target.team_id}/undq`, { method: "POST", body: JSON.stringify({ reason }) });
        toasts.push("success", "Team restored", "Points are re-pushed to the scoreboard.");
      } else if (action === "points") {
        await api(`/api/admin/teams/${target.team_id}/points`, {
          method: "POST",
          body: JSON.stringify({ mode: pointsMode, value: Number(pointsValue), reason }),
        });
        toasts.push("success", "Score adjusted", `Applied ${pointsMode} ${pointsValue} to ${target.team}.`);
      }
      setAction(null);
      setTarget(null);
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function resync(reason: string) {
    setBusy(true);
    setActionError(null);
    try {
      await api("/api/admin/scoreboard/resync", { method: "POST", body: JSON.stringify({ reason }) });
      setResyncOpen(false);
      toasts.push("success", "Re-sync enqueued", "Every team's current score is queued.");
      await load();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const pushes = useMemo(() => {
    const value = scoreboard?.last_pushes ?? scoreboard?.pushes;
    return Array.isArray(value) ? (value.slice(-8).reverse() as Array<Record<string, unknown>>) : [];
  }, [scoreboard]);

  const outbox = (scoreboard?.outbox ?? {}) as {
    failing?: number;
    pending?: number;
    succeeded?: number;
    continuous_failure_alert?: boolean;
  };
  const outboxFailing = Boolean(
    scoreboard &&
      ((typeof outbox.failing === "number" && outbox.failing > 0) || outbox.continuous_failure_alert === true),
  );
  const recentAttempts = useMemo(
    () => (Array.isArray(scoreboard?.recent) ? (scoreboard.recent as Array<Record<string, unknown>>) : []),
    [scoreboard],
  );

  return (
    <div>
      <PageHeader
        eyebrow="05 · Teams"
        title="Teams & scores"
        subtitle="Adjust or reset points, disqualify a team, and force scoreboard re-sync. Every action is audited."
        actions={
          <>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
              Refresh
            </Button>
            <Button
              className="bg-warning text-white hover:bg-warning/90"
              onClick={() => {
                setActionError(null);
                setResyncOpen(true);
              }}
            >
              <RefreshCw aria-hidden="true" />
              Force re-sync
            </Button>
          </>
        }
      />

      {error ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <Card className="teams-board animate-enter">
        <CardHeader className="border-b">
          <CardHeading
            eyebrow="Live ledger"
            title="Team ledger"
            description="Points are clamped to [0, 500] server-side and pushed to the scoreboard sink."
            actions={
              <Badge variant="outline" className="gap-1.5 font-data text-[10px] uppercase tracking-[0.06em]">
                <Users className="size-3 text-muted-foreground" aria-hidden="true" />
                {teams.length} teams
              </Badge>
            }
          />
        </CardHeader>
        <CardContent className="px-0">
          {loading ? (
            <LoadingPanel label="Loading teams…" />
          ) : teams.length === 0 ? (
            <div className="px-4 pb-2">
              <EmptyState
                icon={Users}
                title="No teams yet."
                description="Teams appear once they sign in and the live session engine is running."
              />
            </div>
          ) : (
            <Table>
              <TableHeader>
                <TableRow>
                  <TableHead className="w-14 pl-5">Rank</TableHead>
                  <TableHead>Team</TableHead>
                  <TableHead className="text-right">CTF points</TableHead>
                  <TableHead className="text-right">Last Δ</TableHead>
                  <TableHead>Status</TableHead>
                  <TableHead>Connection</TableHead>
                  <TableHead className="pr-5 text-right">Actions</TableHead>
                </TableRow>
              </TableHeader>
              <TableBody>
                {teams.map((team) => {
                  const row = pointsById.get(team.team_id);
                  const dq = team.status !== "ACTIVE";
                  const delta = row?.last_round_delta;
                  return (
                    <TableRow key={team.team_id} className={cn(dq && "opacity-70")}>
                      <TableCell className="pl-5">
                        <span className="flex items-center gap-1.5">
                          {row?.rank === 1 ? <Trophy className="size-3.5 text-gold" aria-hidden="true" /> : null}
                          <span className="font-data text-[12px] tabular-nums">{row?.rank ?? "—"}</span>
                        </span>
                      </TableCell>
                      <TableCell>
                        <strong className="block text-[13px] font-medium">{team.team}</strong>
                        <span className="font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                          {team.team_id}
                        </span>
                      </TableCell>
                      <TableCell className="text-right">
                        <span className="font-data text-[13px] tabular-nums">
                          {row ? formatPoints(row.ctf_points) : "—"}
                          <span className="text-muted-foreground"> / 500</span>
                        </span>
                        {typeof row?.session_score === "number" ? (
                          <span className="block font-data text-[9px] uppercase tracking-[0.04em] text-muted-foreground">
                            session {formatPoints(row.session_score)}
                          </span>
                        ) : null}
                      </TableCell>
                      <TableCell
                        className={cn(
                          "text-right font-data text-[12px] tabular-nums",
                          delta != null && delta > 0 && "text-primary",
                          delta != null && delta < 0 && "text-destructive",
                          (delta == null || delta === 0) && "text-muted-foreground",
                        )}
                      >
                        {delta != null ? formatSignedDelta(delta) : "—"}
                      </TableCell>
                      <TableCell>
                        {dq ? (
                          <Badge variant="destructive" className="gap-1.5 font-data text-[9px] uppercase tracking-[0.04em]">
                            <Dot tone="destructive" />
                            Disqualified
                          </Badge>
                        ) : (
                          <Badge
                            variant="outline"
                            className="gap-1.5 border-primary/25 bg-primary/10 font-data text-[9px] uppercase tracking-[0.04em] text-primary"
                          >
                            <Dot />
                            Active
                          </Badge>
                        )}
                      </TableCell>
                      <TableCell>
                        <span className="flex items-center gap-2 text-xs">
                          <Dot on={team.connected} label={team.connected ? "Connected" : "Offline"} />
                          {team.connected ? "connected" : "offline"}
                        </span>
                        <span className="font-data text-[9px] uppercase tracking-[0.04em] text-muted-foreground">
                          seat {team.seat}
                        </span>
                      </TableCell>
                      <TableCell className="pr-5 text-right">
                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button variant="ghost" size="icon-sm" aria-label={`Actions for ${team.team}`}>
                              <MoreHorizontal aria-hidden="true" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-48">
                            <DropdownMenuLabel className="font-data text-[9px] uppercase tracking-[0.1em]">
                              {team.team}
                            </DropdownMenuLabel>
                            <DropdownMenuItem onSelect={() => openAction(team, "points")}>
                              <Coins aria-hidden="true" />
                              Adjust points…
                            </DropdownMenuItem>
                            {team.status === "ACTIVE" ? (
                              <DropdownMenuItem variant="destructive" onSelect={() => openAction(team, "dq")}>
                                <ShieldOff aria-hidden="true" />
                                Disqualify team
                              </DropdownMenuItem>
                            ) : (
                              <DropdownMenuItem onSelect={() => openAction(team, "undq")}>
                                <ShieldCheck aria-hidden="true" />
                                Restore team
                              </DropdownMenuItem>
                            )}
                            <DropdownMenuSeparator />
                            <DropdownMenuItem asChild>
                              <Link
                                to={
                                  live
                                    ? `/admin/replay?session=${encodeURIComponent(live.session.id)}`
                                    : "/admin/replay"
                                }
                              >
                                <History aria-hidden="true" />
                                Open replay
                              </Link>
                            </DropdownMenuItem>
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </TableCell>
                    </TableRow>
                  );
                })}
              </TableBody>
            </Table>
          )}
        </CardContent>
      </Card>

      <Card className="outbox-band mt-6">
        <CardHeader className="border-b">
          <CardHeading
            eyebrow="Score integrity"
            title="Scoreboard outbox"
            description="Local mock sink in dev; the rCTF2 webhook in production."
            actions={
              <>
                <Badge
                  variant="outline"
                  className={cn(
                    "gap-1.5 font-data text-[10px] uppercase tracking-[0.06em]",
                    outboxFailing
                      ? "border-destructive/30 bg-destructive/10 text-destructive"
                      : "border-primary/25 bg-primary/10 text-primary",
                  )}
                >
                  <Dot tone={outboxFailing ? "destructive" : "primary"} />
                  {outboxFailing ? "Failing" : "Healthy"}
                </Badge>
                <Button variant="outline" size="sm" onClick={() => setResyncOpen(true)}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Re-sync
                </Button>
              </>
            }
          />
        </CardHeader>
        <CardContent className="space-y-4">
          {scoreboard ? (
            <>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
                <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Failing</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{outbox.failing ?? 0}</div>
                </div>
                <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Pending</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{outbox.pending ?? 0}</div>
                </div>
                <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Succeeded</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{outbox.succeeded ?? 0}</div>
                </div>
                <div className="rounded-lg border border-border/70 bg-muted/25 p-3">
                  <div className="font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">Recent rows</div>
                  <div className="mt-1 font-data text-lg tabular-nums">{recentAttempts.length}</div>
                </div>
              </div>
              {pushes.length > 0 ? (
                <div className="overflow-hidden rounded-lg border border-border/80">
                  <Table>
                    <TableHeader>
                      <TableRow>
                        {Object.keys(pushes[0]).slice(0, 6).map((key) => (
                          <TableHead key={key}>{key}</TableHead>
                        ))}
                      </TableRow>
                    </TableHeader>
                    <TableBody>
                      {pushes.map((push, index) => (
                        <TableRow key={index}>
                          {Object.keys(pushes[0]).slice(0, 6).map((key) => (
                            <TableCell key={key} className="font-data text-[11px] text-muted-foreground">
                              {typeof push[key] === "object" ? JSON.stringify(push[key]) : String(push[key] ?? "—")}
                            </TableCell>
                          ))}
                        </TableRow>
                      ))}
                    </TableBody>
                  </Table>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">No scoreboard pushes recorded yet.</p>
              )}
            </>
          ) : (
            <p className="text-xs text-muted-foreground">Scoreboard summary unavailable.</p>
          )}
        </CardContent>
        <CardFooter className="justify-between border-t bg-muted/30">
          <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
            {pushes.length} recent pushes
          </span>
          <span className="flex items-center gap-1.5 font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
            {outboxFailing ? <TriangleAlert className="size-3.5 text-destructive" aria-hidden="true" /> : null}
            {typeof outbox.failing === "number" ? `${outbox.failing} failing` : "no failures"}
          </span>
        </CardFooter>
      </Card>

      {target && action === "points" ? (
        <Modal
          open
          title={`Adjust ${target.team}`}
          subtitle="Clamped to [0, 500] server-side and pushed to the scoreboard."
          onClose={() => {
            setAction(null);
            setTarget(null);
          }}
          size="sm"
          footer={
            <>
              <Button variant="ghost" onClick={() => setAction(null)} disabled={busy}>
                Cancel
              </Button>
              <Button onClick={() => void runAction(pointsReason)} disabled={busy}>
                {busy ? "Applying…" : "Apply adjustment"}
              </Button>
            </>
          }
        >
          <div className="space-y-4">
            {actionError ? (
              <Alert variant="destructive">
                <AlertDescription>{actionError}</AlertDescription>
              </Alert>
            ) : null}
            <Tabs value={pointsMode} onValueChange={(value) => setPointsMode(value as "set" | "delta")}>
              <TabsList className="w-full" aria-label="Adjustment mode">
                <TabsTrigger value="delta" className="segmented-item flex-1">
                  Delta
                </TabsTrigger>
                <TabsTrigger value="set" className="segmented-item flex-1">
                  Set value
                </TabsTrigger>
              </TabsList>
            </Tabs>
            <Field>
              <FieldLabel htmlFor="points-value">Points</FieldLabel>
              <Input
                id="points-value"
                className="font-data"
                inputMode="numeric"
                value={pointsValue}
                onChange={(event) => setPointsValue(event.target.value.replace(/[^\d-]/g, ""))}
                placeholder={pointsMode === "delta" ? "+10 / -10" : "0…500"}
              />
            </Field>
            <Field>
              <FieldLabel htmlFor="points-reason">
                Reason <span className="text-destructive">*</span>
              </FieldLabel>
              <Textarea
                id="points-reason"
                rows={2}
                value={pointsReason}
                onChange={(event) => setPointsReason(event.target.value)}
                placeholder="Recorded in the admin audit log"
              />
            </Field>
          </div>
        </Modal>
      ) : null}

      <ReasonDialog
        open={action === "dq" || action === "undq"}
        title={action === "dq" ? "Disqualify team" : "Un-disqualify team"}
        description={
          action === "dq"
            ? "Blocks submissions, hides the team from the leaderboard and pushes 0 while preserving the internal score."
            : "Restores the team's score and re-pushes it to the scoreboard."
        }
        confirmLabel={action === "dq" ? "Disqualify" : "Restore team"}
        tone={action === "dq" ? "danger" : "primary"}
        busy={busy}
        error={actionError}
        onCancel={() => {
          setAction(null);
          setTarget(null);
        }}
        onConfirm={(reason) => void runAction(reason)}
      />

      <ReasonDialog
        open={resyncOpen}
        title="Force scoreboard re-sync"
        description="Enqueues every team's current score (0 for disqualified teams)."
        confirmLabel="Enqueue re-sync"
        tone="warn"
        busy={busy}
        error={actionError}
        onCancel={() => setResyncOpen(false)}
        onConfirm={(reason) => void resync(reason)}
      />

      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
