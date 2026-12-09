import { useCallback, useEffect, useRef, useState } from "react";
import {
  Crosshair,
  Eye,
  Hand,
  Info,
  Lock,
  MapPin,
  Maximize2,
  Minimize2,
  PauseCircle,
  Send,
  Timer,
} from "lucide-react";
import { TEAM_COUNT } from "../contracts/constants";
import { audio } from "../audio/audio";
import { useNow } from "../components/hooks";
import { formatMultiplier, formatTimer, isGoldMultiplier } from "../net/format";
import type { LiveGame } from "../net/useLiveGame";
import { ImageViewer } from "./ImageViewer";
import { PinMap } from "../map/PinMap";
import { YearSlider } from "./YearSlider";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Kbd } from "@/components/ui/kbd";
import { Progress } from "@/components/ui/progress";
import { Separator } from "@/components/ui/separator";
import { cn } from "@/lib/utils";

const TEXT_INPUT_TAGS = new Set(["INPUT", "TEXTAREA", "SELECT"]);

function isTypingTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return TEXT_INPUT_TAGS.has(element.tagName) || element.isContentEditable;
}

/** Enter must not steal activation from a focused button or link. */
function isInteractiveTarget(target: EventTarget | null): boolean {
  const element = target as HTMLElement | null;
  if (!element) return false;
  return isTypingTarget(target) || element.tagName === "BUTTON" || element.tagName === "A";
}

export function RoundScreen({ game, shortcutsBlocked = false }: { game: LiveGame; shortcutsBlocked?: boolean }) {
  useNow(120);
  const now = game.now();
  const [expanded, setExpanded] = useState(false);
  const [claiming, setClaiming] = useState(false);
  const chimeRef = useRef(false);
  const lastTickRef = useRef<number | null>(null);

  const remainingMs = game.paused
    ? game.pausedRemainingMs ?? 0
    : game.deadlineAt
      ? Math.max(0, game.deadlineAt - now)
      : null;
  const seconds = remainingMs !== null ? Math.ceil(remainingMs / 1000) : null;
  const durationMs = (game.durationS ?? 90) * 1000;
  const progress = remainingMs !== null ? Math.max(0, Math.min(1, remainingMs / durationMs)) : 1;
  const timerTone =
    remainingMs !== null && remainingMs <= 5000
      ? "is-danger"
      : remainingMs !== null && remainingMs <= 10000
        ? "is-warn"
        : "";

  const lat = game.draft.lat;
  const lng = game.draft.lng;
  const year = game.draft.year;
  const hasPin = Number.isFinite(lat) && Number.isFinite(lng);
  const hasYear = typeof year === "number" && Number.isFinite(year);
  const locked = game.youSubmitted;
  const watcher = !game.isPilot;
  const canSubmit = !watcher && !locked && hasPin && hasYear;

  const holdRemainingMs = game.seat?.hold_until ? Math.max(0, game.seat.hold_until - now) : 0;
  const holdRemainingS = Math.ceil(holdRemainingMs / 1000);
  // On pilot disconnect the server keeps the seat VACANT with hold_until set.
  // The hold banner must remain until that timestamp passes; only then can a
  // teammate take over. A voluntary Hand Off has no hold_until and is instant.
  const holdActive = watcher && game.seat?.status === "vacant" && holdRemainingMs > 0;
  const canTakeOver = watcher && game.seat?.status === "vacant" && holdRemainingMs === 0;

  useEffect(() => {
    if (chimeRef.current) return;
    if (remainingMs !== null && remainingMs > durationMs - 2200) {
      audio.roundGo();
    }
    chimeRef.current = true;
  }, [durationMs, remainingMs]);

  useEffect(() => {
    if (seconds === null || game.paused) return;
    if (seconds > 10 || seconds < 1) return;
    if (lastTickRef.current === seconds) return;
    lastTickRef.current = seconds;
    audio.tick(seconds <= 5);
  }, [seconds, game.paused]);

  const submit = useCallback(() => {
    if (!canSubmit || lat === undefined || lng === undefined || year === undefined) return;
    const requestId = game.submitGuess({ lat, lng, year });
    if (requestId) {
      audio.submit();
      setExpanded(false);
    }
  }, [canSubmit, game, lat, lng, year]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (shortcutsBlocked || isTypingTarget(event.target)) return;
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (event.key === "m" || event.key === "M") {
        event.preventDefault();
        setExpanded((value) => !value);
      } else if (event.key === "Enter") {
        if (canSubmit && !isInteractiveTarget(event.target)) {
          event.preventDefault();
          submit();
        }
      } else if (event.key === "Escape" && expanded) {
        setExpanded(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [canSubmit, expanded, shortcutsBlocked, submit]);

  const takeOver = () => {
    setClaiming(true);
    game.claimPilot();
    window.setTimeout(() => setClaiming(false), 1200);
  };

  const roundLabel = game.totalRounds ? `Round ${game.round} of ${game.totalRounds}` : "Round";
  const submittedTotal = game.activeTeams || TEAM_COUNT;
  const submitLabel = watcher
    ? "Watching · pilot submits"
    : locked
      ? "Submitted ✓"
      : !hasPin
        ? "Place your pin first"
        : !hasYear
          ? "Choose a year first"
          : "Submit guess";

  return (
    <main
      className="round-body mx-auto flex h-[calc(100dvh-4rem)] w-full max-w-[1700px] flex-col gap-3 overflow-hidden px-4 py-4 lg:px-6 lg:py-5"
      data-testid="round-screen"
    >
      <Card className="round-strip flex flex-none flex-row flex-wrap items-center gap-x-3 gap-y-2 border-border/80 px-4 py-2.5 shadow-card">
        <div className="round-strip-title flex min-w-0 items-center gap-2.5" tabIndex={-1}>
          <span className="grid size-9 shrink-0 place-items-center rounded-lg border border-primary/20 bg-primary/[0.07] text-primary">
            <MapPin className="size-4" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span className="eyebrow block max-w-[18ch] truncate font-data text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
              {game.title ?? "Live session"}
            </span>
            <strong className="block text-[15px] font-semibold leading-tight">
              Round {game.round}
              <span className="round-total font-data text-[11px] font-normal text-muted-foreground">
                {" "}/ {game.totalRounds || "—"}
              </span>
            </strong>
          </span>
        </div>

        <Separator orientation="vertical" className="hidden h-8 sm:block" />

        <Badge
          variant="outline"
          className={cn(
            "multiplier-chip h-7 gap-1 px-2 font-data text-[11px] tabular-nums",
            isGoldMultiplier(game.multiplier)
              ? "is-gold border-gold/40 bg-gold/15 text-gold-foreground"
              : "border-border bg-secondary/70 text-foreground",
          )}
          title="Score multiplier for this round"
        >
          <Timer className="size-3" aria-hidden="true" />
          {formatMultiplier(game.multiplier)}
        </Badge>

        <Separator orientation="vertical" className="hidden h-8 sm:block" />

        <div className="round-timer-block flex min-w-[5.5rem] flex-col gap-1">
          <span
            className={cn(
              "round-timer font-data text-[22px] leading-none tabular-nums",
              timerTone === "is-warn" && "is-warn text-warning",
              timerTone === "is-danger" && "is-danger animate-pulse text-destructive",
            )}
            data-testid="round-timer"
            aria-label="Time remaining"
          >
            {remainingMs !== null ? formatTimer(remainingMs) : "—:—"}
          </span>
          <Progress
            value={progress * 100}
            className={cn(
              "round-progress h-1 w-24 bg-muted",
              timerTone === "is-warn" && "[&_[data-slot=progress-indicator]]:bg-gold",
              timerTone === "is-danger" && "[&_[data-slot=progress-indicator]]:bg-destructive",
            )}
            aria-hidden="true"
          />
        </div>

        <Separator orientation="vertical" className="hidden h-8 sm:block" />

        <div className="submitted-count flex items-center gap-2">
          <span className="font-data text-[11px] text-muted-foreground" data-testid="submitted-progress">
            <strong className="text-sm font-medium text-foreground tabular-nums">{game.submittedCount}</strong> /{" "}
            {submittedTotal} <span className="submitted-word hidden text-[9px] uppercase tracking-[0.08em] xl:inline">submitted</span>
          </span>
          <Progress
            value={(game.submittedCount / Math.max(1, submittedTotal)) * 100}
            className="h-1 w-12 bg-muted [&_[data-slot=progress-indicator]]:bg-primary xl:w-20"
            aria-hidden="true"
          />
        </div>

        <span className="spacer flex-1" />

        {game.paused ? (
          <Badge
            variant="outline"
            className="round-note is-warn h-6 gap-1 border-warning/30 bg-gold-soft px-2 font-data text-[9px] uppercase tracking-[0.06em] text-warning"
          >
            <PauseCircle className="size-3" aria-hidden="true" />
            Paused by organizers
          </Badge>
        ) : null}

        {locked ? (
          <Badge
            variant="outline"
            className="round-note is-locked h-6 gap-1 border-primary/25 bg-primary/10 px-2 font-data text-[9px] uppercase tracking-[0.06em] text-primary"
            data-testid="submitted-lock"
          >
            <Lock className="size-3" aria-hidden="true" />
            Submitted · locked
          </Badge>
        ) : null}
      </Card>

      {holdActive ? (
        <Alert
          className="round-banner pilot-hold flex-none border-warning/35 bg-gold-soft px-4 py-2.5 text-warning"
          data-testid="pilot-hold-banner"
        >
          <Hand className="size-4" aria-hidden="true" />
          <AlertTitle className="text-[13px]">
            Pilot disconnected / seat held for {holdRemainingS}s
          </AlertTitle>
          <AlertDescription className="text-xs text-warning/80">
            The original tab can reload and reclaim. After the hold, anyone on your team can take over.
          </AlertDescription>
        </Alert>
      ) : null}

      {canTakeOver ? (
        <Alert className="round-banner take-over-banner flex-none items-center gap-3 border-gold/40 bg-gold-soft px-4 py-2.5">
          <Info className="size-4 text-gold-foreground" aria-hidden="true" />
          <AlertTitle className="text-[13px]">Pilot seat is open.</AlertTitle>
          <AlertDescription className="text-xs">
            Take over to place the pin and choose the year for your team.
          </AlertDescription>
          <Button
            size="sm"
            className="ml-auto h-7 gap-1.5 shadow-brand"
            onClick={takeOver}
            disabled={claiming}
            data-testid="take-over"
          >
            <Hand className="size-3.5" aria-hidden="true" />
            {claiming ? "Claiming…" : "Take Pilot"}
          </Button>
        </Alert>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(350px,430px)] gap-3">
        <Card className="photo-panel min-h-0 gap-0 overflow-hidden border-border/80 p-0 shadow-card">
          <div className="photo-matte-head flex flex-none items-center justify-between gap-3 border-b border-border/70 bg-muted/25 px-4 py-2">
            <span className="font-data text-[9px] uppercase tracking-[0.12em] text-muted-foreground">
              Plate {String(game.round).padStart(2, "0")} / live photo
            </span>
            <span
              className={cn(
                "font-data text-[9px] uppercase tracking-[0.08em]",
                locked ? "text-primary" : watcher ? "text-muted-foreground" : "text-gold-foreground",
              )}
            >
              {locked ? "Guess locked" : watcher ? "Watching pilot" : "Your guess is live"}
            </span>
          </div>

          <AspectRatio ratio={16 / 9} className="min-h-0 flex-1 overflow-hidden bg-[#ebe5d7]">
            <ImageViewer
              url={game.imageUrl}
              width={game.imageMeta?.width}
              height={game.imageMeta?.height}
              loading={game.imagePreparing}
              error={game.imageError}
            />
          </AspectRatio>

          <div className="photo-caption flex flex-none items-center justify-between gap-3 border-t border-border/70 px-4 py-1.5 font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
            <span>Encrypted at rest · unlocked for the round</span>
            <span className="tabular-nums">
              {game.imageMeta ? `${game.imageMeta.width} × ${game.imageMeta.height}` : "— × —"}
            </span>
          </div>
        </Card>

        <Card className="round-rail min-h-0 gap-0 overflow-hidden border-border/80 p-0 shadow-card">
          <div className="rail-head flex flex-none items-start gap-3 px-4 pb-2.5 pt-3">
            <span className="rail-index mt-0.5 font-data text-[10px] font-medium tracking-[0.1em] text-muted-foreground">
              01
            </span>
            <div className="rail-head-copy min-w-0 flex-1">
              <h2 className="flex items-center gap-1.5 text-sm font-semibold leading-tight">
                <Crosshair className="size-3.5 text-primary" aria-hidden="true" />
                Location
              </h2>
              <p className="rail-note mt-0.5 text-[11px] leading-snug text-muted-foreground">
                {watcher ? "Live pilot pin, read-only" : hasPin ? "Drag the pin to adjust" : "Click the camera spot"}
              </p>
            </div>
            <div className="rail-head-meta flex shrink-0 flex-col items-end gap-1">
              <span className="rail-coords font-data text-[10px] tabular-nums text-muted-foreground">
                {hasPin ? `${lat!.toFixed(3)}, ${lng!.toFixed(3)}` : "No pin"}
              </span>
              <Button
                variant="ghost"
                size="xs"
                className="rail-action h-6 gap-1 px-1.5 font-data text-[9px] uppercase tracking-[0.06em] text-primary"
                onClick={() => setExpanded((value) => !value)}
                data-testid="map-expand"
                title="Expand map (M)"
              >
                {expanded ? <Minimize2 className="size-3" aria-hidden="true" /> : <Maximize2 className="size-3" aria-hidden="true" />}
                {expanded ? "Close" : "Expand"}
              </Button>
            </div>
          </div>

          <div className="relative mx-3 mb-3 min-h-[180px] flex-1 overflow-hidden rounded-lg border border-border/70">
            <PinMap
              value={hasPin ? { lat: lat!, lng: lng! } : undefined}
              readOnly={watcher || locked}
              onChange={(next) => game.updateDraft(next)}
              className="round-map h-full w-full"
            />
          </div>

          <div className="rail-year flex-none border-t border-border/70 px-4 py-3">
            <YearSlider
              value={hasYear ? year : undefined}
              onChange={(next) => game.updateDraft({ year: next })}
              disabled={watcher || locked}
            />
            {watcher && hasYear ? (
              <p className="rail-footnote mt-2 font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                Pilot's current year / {year}
              </p>
            ) : null}
          </div>

          <div className="rail-submit flex-none border-t border-border/70 bg-muted/20 px-4 py-3">
            <div className="mb-2 flex items-center gap-2">
              <span className="rail-index font-data text-[9px] tracking-[0.1em] text-muted-foreground">03</span>
              <span className="font-data text-[9px] uppercase tracking-[0.1em] text-muted-foreground">
                {hasPin ? "Pin set" : "No pin"} / {hasYear ? `Year ${year}` : "No year"}
              </span>
              <span className="ml-auto inline-flex items-center gap-1 font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                <Lock className="size-2.5" aria-hidden="true" />
                First submit is final
              </span>
            </div>

            <Button
              className={cn(
                "submit-button h-11 w-full gap-2 text-sm font-medium shadow-brand",
                locked && "is-locked",
              )}
              onClick={submit}
              disabled={!canSubmit}
              data-testid="submit-button"
            >
              {canSubmit ? <Send className="size-4" aria-hidden="true" /> : locked ? <Lock className="size-4" aria-hidden="true" /> : <Eye className="size-4" aria-hidden="true" />}
              {submitLabel}
            </Button>

            <div className="submit-caption mt-2 flex items-center justify-between gap-2 font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
              {watcher ? (
                <span>Only the pilot can submit for your team.</span>
              ) : locked ? (
                <span>Your guess is locked for this round.</span>
              ) : (
                <>
                  <span>Auto-submits at 0:00 with a pin and year.</span>
                  <span className="kbd-hint inline-flex items-center gap-1">
                    <Kbd className="h-4 min-w-4 px-1 text-[9px]">Enter</Kbd> submit
                    <Kbd className="ml-1 h-4 min-w-4 px-1 text-[9px]">M</Kbd> map
                  </span>
                </>
              )}
            </div>
          </div>
        </Card>
      </div>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent
          showCloseButton={false}
          className="map-overlay flex h-[min(92dvh,980px)] w-full max-w-[min(96vw,1500px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,1500px)]"
          data-testid="map-overlay"
        >
          <DialogHeader className="flex flex-none flex-row items-center justify-between gap-4 border-b border-border/70 px-5 py-4">
            <div className="min-w-0 space-y-0.5">
              <span className="font-data text-[9px] uppercase tracking-[0.14em] text-muted-foreground">
                Location / {roundLabel}
              </span>
              <DialogTitle className="font-display text-2xl font-normal leading-tight">
                {watcher ? "Pilot pin, read-only" : hasPin ? "Drag to adjust your pin" : "Click the camera location"}
              </DialogTitle>
              <DialogDescription className="text-xs text-muted-foreground">
                Expanded map. The photo keeps its zoom while this is open.
              </DialogDescription>
            </div>
            <div className="flex shrink-0 items-center gap-3">
              <span className="map-overlay-meta font-data text-[11px] tabular-nums text-muted-foreground">
                {hasPin ? `${lat!.toFixed(4)}, ${lng!.toFixed(4)}` : "No pin"}
              </span>
              <Button variant="outline" size="sm" onClick={() => setExpanded(false)}>
                Close / Esc
              </Button>
            </div>
          </DialogHeader>
          <div className="map-overlay-body min-h-0 flex-1 p-3">
            <PinMap
              value={hasPin ? { lat: lat!, lng: lng! } : undefined}
              readOnly={watcher || locked}
              onChange={(next) => game.updateDraft(next)}
              className="expanded-map h-full w-full"
            />
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
