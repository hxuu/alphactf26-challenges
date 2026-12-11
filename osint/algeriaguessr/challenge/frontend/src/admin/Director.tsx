import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Ban,
  Pause,
  Play,
  Plus,
  Radio,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  SkipForward,
  Timer,
  TriangleAlert,
  History,
} from "lucide-react";
import { api, ApiError, errorMessage } from "../net/api";
import { countryName } from "../contracts/countries";
import { formatDistance, formatTimer, formatYear } from "../net/format";
import { useInterval } from "../components/hooks";
import { Modal } from "../components/Modal";
import { ReasonDialog } from "../components/ReasonDialog";
import { ToastHost, useToasts } from "../components/Toasts";
import { SessionStatusPill } from "../components/StatusPill";
import { Alert, AlertDescription } from "@/components/ui/alert";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogMedia,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Progress } from "@/components/ui/progress";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";
import { CardHeading, Dot, EmptyState, FactGrid, LoadingPanel, PageHeader, adminImageUrl } from "./components";
import { fetchAdminImage, type AdminImage, type LiveState } from "./types";

type ActionKind =
  | "start"
  | "pause"
  | "resume"
  | "extend30"
  | "extend60"
  | "skip"
  | "void-round"
  | "void-session"
  | "resync";

const ACTION_COPY: Record<ActionKind, { title: string; description: string; confirm: string; tone: "primary" | "danger" | "warn" }> = {
  start: { title: "Start session", description: "Begins the 10-second countdown and preloads round 1.", confirm: "Start session", tone: "primary" },
  pause: { title: "Pause session", description: "Freezes the monotonic round timer for every team.", confirm: "Pause", tone: "warn" },
  resume: { title: "Resume session", description: "Restores the exact remaining round time.", confirm: "Resume", tone: "primary" },
  extend30: { title: "Extend round +30 s", description: "Shifts the deadline by 30 seconds and broadcasts round_extended.", confirm: "+30 s", tone: "primary" },
  extend60: { title: "Extend round +60 s", description: "Shifts the deadline by 60 seconds and broadcasts round_extended.", confirm: "+60 s", tone: "primary" },
  skip: { title: "Skip round", description: "Closes the round immediately with auto-submit, then moves to Reveal.", confirm: "Skip round", tone: "warn" },
  "void-round": { title: "Void round", description: "Excludes the round from max_possible_t2. Works live or retroactively.", confirm: "Void round", tone: "danger" },
  "void-session": { title: "Void session", description: "Cancels the live session or reverses a completed one with idempotent ledger rows.", confirm: "Void session", tone: "danger" },
  resync: { title: "Force scoreboard re-sync", description: "Enqueues every team's current score (0 for DQ) to the scoreboard outbox.", confirm: "Re-sync scoreboard", tone: "warn" },
};

const STATE_WORD: Record<string, string> = {
  DRAFT: "Draft",
  LOBBY: "Lobby open",
  COUNTDOWN: "Countdown",
  ROUND_ACTIVE: "Round live",
  PAUSED: "Paused",
  ROUND_REVEAL: "Reveal",
  SESSION_COMPLETE: "Complete",
  VOIDED: "Voided",
};

export function Director() {
  const toasts = useToasts();
  const [live, setLive] = useState<LiveState | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [action, setAction] = useState<ActionKind | null>(null);
  const [busy, setBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [voidRoundOpen, setVoidRoundOpen] = useState(false);
  const [voidRound, setVoidRound] = useState("1");
  const [voidRoundReason, setVoidRoundReason] = useState("");
  const [voidConfirmOpen, setVoidConfirmOpen] = useState(false);
  const [truthImage, setTruthImage] = useState<AdminImage | null>(null);
  const [scoreboard, setScoreboard] = useState<Record<string, unknown> | null>(null);
  const [now, setNow] = useState(() => Date.now());

  const load = useCallback(async (quiet = false) => {
    if (!quiet) setLoading(true);
    try {
      const response = await api<LiveState>("/api/admin/live");
      setLive(response);
      setError(null);
    } catch (err) {
      if (err instanceof ApiError && err.code === "no_live_session") {
        setLive(null);
        setError(null);
      } else {
        setError(errorMessage(err));
      }
    } finally {
      if (!quiet) setLoading(false);
    }
  }, []);

  const loadScoreboard = useCallback(async () => {
    try {
      const response = await api<Record<string, unknown>>("/api/admin/scoreboard");
      setScoreboard(response);
    } catch {
      // optional panel
    }
  }, []);

  useEffect(() => {
    void load();
    void loadScoreboard();
  }, [load, loadScoreboard]);

  useInterval(() => {
    if (document.visibilityState !== "visible") return;
    void load(true);
    setNow(Date.now());
  }, 2000);

  const round = live?.round ?? 0;
  const roundMeta = useMemo(
    () => live?.session.rounds?.find((item) => item.round === round) ?? null,
    [live, round],
  );
  const roundImageId = roundMeta?.image_id ?? roundMeta?.image?.id;

  useEffect(() => {
    if (!roundImageId) {
      setTruthImage(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const image = await fetchAdminImage(roundImageId);
        if (!cancelled) setTruthImage(image);
      } catch {
        if (!cancelled) setTruthImage(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [roundImageId]);

  useEffect(() => {
    if (live?.round) setVoidRound(String(live.round));
  }, [live?.round]);

  const remainingMs = useMemo(() => {
    if (!live) return null;
    if (live.state === "PAUSED") return live.paused_remaining_ms ?? null;
    if (live.deadline_at) return Math.max(0, live.deadline_at - now);
    return null;
  }, [live, now]);

  const truth = useMemo(() => {
    if (!truthImage) return null;
    if (truthImage.true_lat == null || truthImage.true_lng == null || truthImage.true_year == null) return null;
    return { lat: truthImage.true_lat, lng: truthImage.true_lng, year: truthImage.true_year };
  }, [truthImage]);

  async function mutate(reason: string) {
    if (!live || !action) return;
    setBusy(true);
    setActionError(null);
    const sessionId = live.session.id;
    try {
      switch (action) {
        case "start":
          await api(`/api/admin/sessions/${sessionId}/start`, { method: "POST", body: JSON.stringify({ reason }) });
          break;
        case "pause":
          await api(`/api/admin/sessions/${sessionId}/pause`, { method: "POST", body: JSON.stringify({ reason }) });
          break;
        case "resume":
          await api(`/api/admin/sessions/${sessionId}/resume`, { method: "POST", body: JSON.stringify({ reason }) });
          break;
        case "extend30":
          await api(`/api/admin/sessions/${sessionId}/extend`, {
            method: "POST",
            body: JSON.stringify({ seconds: 30, reason }),
          });
          break;
        case "extend60":
          await api(`/api/admin/sessions/${sessionId}/extend`, {
            method: "POST",
            body: JSON.stringify({ seconds: 60, reason }),
          });
          break;
        case "skip":
          await api(`/api/admin/sessions/${sessionId}/skip-round`, { method: "POST", body: JSON.stringify({ reason }) });
          break;
        case "void-session":
          await api(`/api/admin/sessions/${sessionId}/void`, { method: "POST", body: JSON.stringify({ reason }) });
          break;
        case "resync":
          await api("/api/admin/scoreboard/resync", { method: "POST", body: JSON.stringify({ reason }) });
          break;
        default:
          break;
      }
      setAction(null);
      toasts.push("success", ACTION_COPY[action].title, "Applied and recorded in the audit log.");
      await load(true);
      await loadScoreboard();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function submitVoidRound() {
    if (!live) return;
    if (!voidRoundReason.trim()) {
      toasts.push("error", "Reason required", "Retroactive voids are audited like every admin mutation.");
      return;
    }
    const roundNumber = Number(voidRound);
    if (!Number.isInteger(roundNumber) || roundNumber < 1) {
      toasts.push("error", "Invalid round", "Pick a round number.");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/admin/sessions/${live.session.id}/void-round`, {
        method: "POST",
        body: JSON.stringify({ round: roundNumber, reason: voidRoundReason.trim() }),
      });
      setVoidRoundOpen(false);
      setVoidRoundReason("");
      toasts.push("success", `Round ${roundNumber} voided`, "max_possible_t2 recalculated.");
      await load(true);
    } catch (err) {
      toasts.push("error", "Void round failed", err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const outbox = (scoreboard?.outbox ?? {}) as { failing?: number; continuous_failure_alert?: boolean };
  const outboxFailing = Boolean(
    scoreboard &&
      ((typeof outbox.failing === "number" && outbox.failing > 0) || outbox.continuous_failure_alert === true),
  );
  const timerWarn = remainingMs !== null && remainingMs <= 10000;
  const durationMs = roundMeta?.duration_s ? roundMeta.duration_s * 1000 : null;
  const timerProgress =
    remainingMs !== null && durationMs ? Math.max(0, Math.min(100, (remainingMs / durationMs) * 100)) : 0;
  const submitted = live?.counts?.submitted ?? 0;
  const activeTeams = live?.counts?.active ?? live?.teams?.length ?? 0;

  return (
    <div>
      <PageHeader
        eyebrow="04 · Director"
        title="Session control"
        subtitle="Start, pause, extend, skip and void with full audit reasons. The truth preview is admin-only."
        actions={
          <>
            <Badge variant="outline" className="gap-1.5 font-data text-[10px] uppercase tracking-[0.06em]">
              <Timer className="size-3 text-muted-foreground" aria-hidden="true" />
              poll 2 s
            </Badge>
            <Button variant="outline" onClick={() => void load()} disabled={loading}>
              <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
              Refresh
            </Button>
            <Button asChild variant="ghost">
              <Link to="/admin/replay">
                <History className="size-4" aria-hidden="true" />
                Replay
              </Link>
            </Button>
          </>
        }
      />

      {error ? (
        <Alert variant="destructive" className="mb-4">
          <TriangleAlert aria-hidden="true" />
          <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button variant="outline" size="sm" onClick={() => void load()}>
              Retry
            </Button>
          </AlertDescription>
        </Alert>
      ) : null}

      {loading && !live ? (
        <LoadingPanel label="Loading live dashboard…" />
      ) : live ? (
        <div className="space-y-6">
          <Card className="director-board animate-enter overflow-hidden [--card-spacing:0px]">
            <div className="grid gap-0 lg:grid-cols-[1.05fr_1fr]">
              <div className="p-6">
                <span className="font-data text-[10px] uppercase tracking-[0.18em] text-primary">Active session</span>
                <h2 className="mt-1 font-display text-[2.4rem] leading-[1.02] tracking-[-0.03em] text-foreground">
                  {live.session.title}
                </h2>
                <div className="mt-2 flex flex-wrap items-center gap-2">
                  <SessionStatusPill state={live.state} />
                  <span className="font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                    {live.session.id.slice(0, 8)} · {live.session.rounds?.length ?? 0} rounds
                  </span>
                </div>
                <FactGrid
                  className="mt-6"
                  items={[
                    { label: "Round", value: live.round ? `${live.round} / ${live.session.rounds?.length ?? 0}` : "—" },
                    { label: "Submitted", value: `${submitted} / ${activeTeams}` },
                    { label: "Budget", value: `${live.session.ctf_budget} pts` },
                    {
                      label: "Scoreboard",
                      value: outboxFailing ? "failing" : "healthy",
                      hint: outboxFailing ? "outbox needs attention" : undefined,
                    },
                  ]}
                />
              </div>
              <div className="relative flex flex-col justify-center border-t border-border/80 bg-foreground/[0.025] p-6 lg:border-l lg:border-t-0">
                <div className="flex items-center justify-between">
                  <span className="font-data text-[10px] uppercase tracking-[0.16em] text-muted-foreground">
                    Remaining
                  </span>
                  <Timer className="size-4 text-muted-foreground" aria-hidden="true" />
                </div>
                <div
                  className={cn(
                    "mt-1 font-data text-[clamp(3.5rem,9vw,6.5rem)] font-medium leading-none tracking-[-0.05em] tabular-nums",
                    remainingMs === null ? "text-[2.5rem] tracking-[-0.02em]" : timerWarn ? "text-destructive" : "text-foreground",
                  )}
                >
                  {remainingMs !== null ? formatTimer(remainingMs) : STATE_WORD[live.state] ?? live.state}
                </div>
                <Progress className="mt-4 h-1.5" value={timerProgress} />
                <div className="mt-2 flex items-center justify-between font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                  <span>{remainingMs !== null ? "mm:ss · monotonic" : "no active round clock"}</span>
                  <span>{roundMeta ? `round ${roundMeta.round} · x${roundMeta.multiplier}` : "idle"}</span>
                </div>
              </div>
            </div>
          </Card>

          {live.state === "PAUSED" ? (
            <Alert>
              <Pause aria-hidden="true" />
              <AlertDescription className="text-foreground">
                Session paused — the monotonic remaining time is frozen for every team.
              </AlertDescription>
            </Alert>
          ) : null}
          {outboxFailing ? (
            <Alert variant="destructive">
              <TriangleAlert aria-hidden="true" />
              <AlertDescription className="flex flex-wrap items-center justify-between gap-3">
                <span>
                  Scoreboard outbox is failing. Check <span className="font-data text-xs">/api/admin/scoreboard</span> and
                  force a re-sync.
                </span>
                <Button variant="outline" size="sm" onClick={() => setAction("resync")}>
                  <RefreshCw className="size-3.5" aria-hidden="true" />
                  Force re-sync
                </Button>
              </AlertDescription>
            </Alert>
          ) : null}

          <div className="grid gap-6 xl:grid-cols-12">
            <Card className="xl:col-span-7">
              <CardHeader className="border-b">
                <CardHeading
                  eyebrow="Operations"
                  title="Controls"
                  description="Every control requires an audit reason; destructive actions confirm first."
                  actions={
                    <Badge variant="outline" className="font-data text-[10px] uppercase tracking-[0.06em]">
                      reason on every action
                    </Badge>
                  }
                />
              </CardHeader>
              <CardContent className="space-y-4">
                <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                  {live.state === "LOBBY" ? (
                    <Button className="col-span-2 sm:col-span-1" onClick={() => setAction("start")}>
                      <Play aria-hidden="true" />
                      Start session
                    </Button>
                  ) : null}
                  <Button variant="outline" onClick={() => setAction("pause")} disabled={live.state === "PAUSED"}>
                    <Pause aria-hidden="true" />
                    Pause
                  </Button>
                  <Button variant="outline" onClick={() => setAction("resume")} disabled={live.state !== "PAUSED"}>
                    <RotateCcw aria-hidden="true" />
                    Resume
                  </Button>
                  <Button variant="outline" onClick={() => setAction("extend30")}>
                    <Plus aria-hidden="true" />
                    Extend +30 s
                  </Button>
                  <Button variant="outline" onClick={() => setAction("extend60")}>
                    <Plus aria-hidden="true" />
                    Extend +60 s
                  </Button>
                  <Button
                    className="bg-warning text-white hover:bg-warning/90"
                    onClick={() => setAction("skip")}
                  >
                    <SkipForward aria-hidden="true" />
                    Skip round
                  </Button>
                  <Button variant="outline" onClick={() => setVoidRoundOpen(true)}>
                    <Ban aria-hidden="true" />
                    Void round…
                  </Button>
                  <Button
                    variant="destructive"
                    className="col-span-2 sm:col-span-1"
                    onClick={() => setVoidConfirmOpen(true)}
                  >
                    <ShieldAlert aria-hidden="true" />
                    Void session
                  </Button>
                  <Button variant="ghost" onClick={() => setAction("resync")}>
                    <RefreshCw aria-hidden="true" />
                    Force re-sync
                  </Button>
                </div>
                <p className="text-xs leading-relaxed text-muted-foreground">
                  Every control appends to the admin audit log. Voided rounds recalculate <span className="font-data">max_possible_t2</span>.
                </p>
              </CardContent>
            </Card>

            <Card className="xl:col-span-5">
              <CardHeader className="border-b">
                <CardHeading
                  eyebrow="Round truth"
                  title="Truth preview"
                  actions={
                    <Badge
                      variant="outline"
                      className="border-gold/30 bg-gold/10 font-data text-[10px] uppercase tracking-[0.06em] text-gold-foreground"
                    >
                      admin only
                    </Badge>
                  }
                />
              </CardHeader>
              <CardContent>
                {truthImage ? (
                  <div className="space-y-4">
                    <div className="overflow-hidden rounded-lg border border-border/80 bg-[#ebe5d7]">
                      <img
                        src={adminImageUrl(truthImage, "served")}
                        alt="Current round served"
                        className="h-52 w-full object-contain"
                      />
                    </div>
                    <FactGrid
                      columns={2}
                      items={[
                        { label: "Place", value: truthImage.place_name },
                        { label: "Truth year", value: truthImage.true_year != null ? formatYear(truthImage.true_year) : "—" },
                        { label: "Camera", value: truth ? `${truth.lat.toFixed(4)}, ${truth.lng.toFixed(4)}` : "—" },
                        { label: "Country", value: countryName(truthImage.wilaya) },
                      ]}
                    />
                  </div>
                ) : (
                  <EmptyState icon={Radio} title="No active round image." description="The truth appears once a round is live." />
                )}
              </CardContent>
            </Card>
          </div>

          <Card className="live-teams">
            <CardHeader className="border-b">
              <CardHeading
                eyebrow="Live board"
                title="Teams"
                actions={
                  <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                    {live.teams?.length ?? 0} teams · connection / seat / submitted
                  </span>
                }
              />
            </CardHeader>
            <CardContent className="px-0">
              {live.teams?.length ? (
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="pl-5">Team</TableHead>
                      <TableHead>Link</TableHead>
                      <TableHead>Seat</TableHead>
                      <TableHead>Submitted</TableHead>
                      <TableHead>Draft</TableHead>
                      <TableHead>Guess</TableHead>
                      <TableHead className="text-right">Distance</TableHead>
                      <TableHead className="pr-5 text-right">Year Δ</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {(live.teams ?? []).map((team) => (
                      <TableRow key={team.team_id} className={cn(team.submitted && "bg-primary/[0.035]")}>
                        <TableCell className="pl-5">
                          <strong className="block text-[13px] font-medium">{team.team}</strong>
                          <span className="font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                            {team.team_id}
                          </span>
                        </TableCell>
                        <TableCell>
                          <span className="flex items-center gap-2 text-xs">
                            <Dot on={team.connected} label={team.connected ? "Connected" : "Offline"} />
                            {team.status === "ACTIVE" ? "active" : "DQ"}
                          </span>
                        </TableCell>
                        <TableCell className="font-data text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                          {team.seat}
                        </TableCell>
                        <TableCell>
                          <span className="flex items-center gap-2 font-data text-[11px]">
                            <Dot on={team.submitted} tone="gold" label={team.submitted ? "Submitted" : "Not submitted"} />
                            {team.submitted ? "yes" : "no"}
                            {team.auto_submitted ? (
                              <span className="font-data text-[9px] uppercase text-muted-foreground">auto</span>
                            ) : null}
                          </span>
                        </TableCell>
                        <TableCell className="font-data text-[11px] text-muted-foreground">
                          {team.has_draft ? "yes" : "—"}
                        </TableCell>
                        <TableCell className="font-data text-[11px] text-muted-foreground">
                          {team.lat != null && team.lng != null
                            ? `${team.lat.toFixed(3)}, ${team.lng.toFixed(3)}${
                                team.year != null ? ` · ${formatYear(team.year)}` : ""
                              }`
                            : "—"}
                        </TableCell>
                        <TableCell className="text-right font-data text-[11px] tabular-nums">
                          {team.distance_km != null ? formatDistance(team.distance_km) : "—"}
                        </TableCell>
                        <TableCell className="pr-5 text-right font-data text-[11px] tabular-nums">
                          {team.year_delta != null ? team.year_delta : "—"}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              ) : (
                <div className="px-4 pb-2">
                  <EmptyState icon={Radio} title="No teams connected." description="Teams appear here as they sign in." />
                </div>
              )}
            </CardContent>
          </Card>
        </div>
      ) : (
        <div className="py-10">
          <EmptyState
            icon={Radio}
            title="No live session."
            description="Publish and start a session from the Session Builder to see the live dashboard."
            action={
              <Button asChild>
                <Link to="/admin/sessions">Open Session Builder</Link>
              </Button>
            }
          />
        </div>
      )}

      <ReasonDialog
        open={action !== null && action !== "void-round"}
        title={action ? ACTION_COPY[action].title : ""}
        description={action ? ACTION_COPY[action].description : undefined}
        confirmLabel={action ? ACTION_COPY[action].confirm : "Confirm"}
        tone={action ? ACTION_COPY[action].tone : "primary"}
        requireReason
        busy={busy}
        error={actionError}
        onCancel={() => {
          setAction(null);
          setActionError(null);
        }}
        onConfirm={(reason) => void mutate(reason)}
      />

      <AlertDialog open={voidConfirmOpen} onOpenChange={setVoidConfirmOpen}>
        <AlertDialogContent className="sm:max-w-md">
          <AlertDialogHeader>
            <AlertDialogMedia className="bg-destructive/10 text-destructive">
              <ShieldAlert aria-hidden="true" />
            </AlertDialogMedia>
            <AlertDialogTitle>Void this session?</AlertDialogTitle>
            <AlertDialogDescription>
              This cancels the live session or reverses a completed one with idempotent ledger rows. You will be asked
              for an audit reason next.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <AlertDialogAction variant="destructive" onClick={() => setAction("void-session")}>
              Continue
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      <Modal
        open={voidRoundOpen}
        title="Void round"
        subtitle="Works live or retroactively. Voided rounds are excluded from max_possible_t2."
        onClose={() => setVoidRoundOpen(false)}
        size="sm"
        footer={
          <>
            <Button variant="ghost" onClick={() => setVoidRoundOpen(false)} disabled={busy}>
              Cancel
            </Button>
            <Button variant="destructive" onClick={() => void submitVoidRound()} disabled={busy}>
              {busy ? "Working…" : "Void round"}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field>
            <FieldLabel htmlFor="void-round-number">Round number</FieldLabel>
            <Input
              id="void-round-number"
              className="font-data"
              inputMode="numeric"
              value={voidRound}
              onChange={(event) => setVoidRound(event.target.value.replace(/[^\d]/g, ""))}
            />
            <FieldDescription>Retroactive rounds recalculate session CTF points.</FieldDescription>
          </Field>
          <Field>
            <FieldLabel htmlFor="void-round-reason">
              Reason <span className="text-destructive">*</span>
            </FieldLabel>
            <Textarea
              id="void-round-reason"
              rows={3}
              value={voidRoundReason}
              onChange={(event) => setVoidRoundReason(event.target.value)}
              placeholder="Why is this round being voided?"
            />
          </Field>
        </div>
      </Modal>

      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
