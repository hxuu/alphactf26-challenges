import { useCallback, useEffect, useRef, useState } from "react";
import { Eye, Hand, Lock, Maximize2, Minimize2, PauseCircle, Send } from "lucide-react";
import { TEAM_COUNT } from "../contracts/constants";
import { audio } from "../audio/audio";
import { useNow } from "../components/hooks";
import { formatMultiplier, formatTimer, isGoldMultiplier } from "../net/format";
import type { LiveGame } from "../net/useLiveGame";
import { ImageViewer } from "./ImageViewer";
import { PinMap } from "../map/PinMap";
import { YearSlider } from "./YearSlider";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Progress } from "@/components/ui/progress";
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
      className="round-body mx-auto flex h-[calc(100dvh-3.5rem)] w-full max-w-[1700px] flex-col gap-3 overflow-hidden px-4 py-3 lg:px-6 lg:py-4"
      data-testid="round-screen"
    >
      <div className="round-strip relative flex flex-none flex-wrap items-center gap-x-4 gap-y-2 border-b border-border pb-2.5">
        <div className="round-strip-title flex items-baseline gap-2 leading-none" tabIndex={-1}>
          <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Round</span>
          <strong className="font-display text-3xl font-normal leading-none tracking-[-0.02em]">
            {game.round}
            <span className="round-total ml-1 font-data text-[11px] font-normal tracking-normal text-muted-foreground">
              / {game.totalRounds || "—"}
            </span>
          </strong>
        </div>

        <span className="hidden h-5 w-px bg-border sm:block" aria-hidden="true" />

        <Badge
          variant="outline"
          className={cn(
            "multiplier-chip h-6 gap-1 rounded-md px-2 font-data text-[11px] tabular-nums",
            isGoldMultiplier(game.multiplier)
              ? "is-gold border-gold/40 bg-gold/15 text-gold-foreground"
              : "border-border bg-secondary/60 text-foreground",
          )}
          title="Score multiplier for this round"
        >
          {formatMultiplier(game.multiplier)}
        </Badge>

        <div className="round-timer-block flex items-center gap-2.5">
          <span
            className={cn(
              "round-timer font-data text-[26px] leading-none tabular-nums",
              timerTone === "is-warn" && "is-warn text-warning",
              timerTone === "is-danger" && "is-danger animate-pulse text-destructive",
            )}
            data-testid="round-timer"
            aria-label="Time remaining"
          >
            {remainingMs !== null ? formatTimer(remainingMs) : "—:—"}
          </span>
        </div>

        <div className="submitted-count ml-auto flex items-center gap-2">
          <span className="font-data text-[13px] tabular-nums text-foreground" data-testid="submitted-progress">
            {game.submittedCount}
            <span className="mx-0.5 text-muted-foreground/60">/</span>
            <span className="text-muted-foreground">{submittedTotal}</span>
          </span>
          <span className="hidden font-data text-[9px] tracking-[0.08em] text-muted-foreground uppercase xl:inline">
            submitted
          </span>
          <Progress
            value={(game.submittedCount / Math.max(1, submittedTotal)) * 100}
            className="h-1 w-10 bg-muted [&_[data-slot=progress-indicator]]:bg-primary xl:w-16"
            aria-hidden="true"
          />
        </div>

        {game.paused ? (
          <Badge
            variant="outline"
            className="round-note is-warn h-6 gap-1 border-warning/30 bg-gold-soft px-2 font-data text-[9px] tracking-[0.04em] text-warning uppercase"
          >
            <PauseCircle className="size-3" aria-hidden="true" />
            Paused
          </Badge>
        ) : null}

        {locked ? (
          <Badge
            variant="outline"
            className="round-note is-locked h-6 gap-1 border-primary/25 bg-primary/10 px-2 font-data text-[9px] tracking-[0.04em] text-primary uppercase"
            data-testid="submitted-lock"
          >
            <Lock className="size-3" aria-hidden="true" />
            Locked
          </Badge>
        ) : null}

        <Progress
          value={progress * 100}
          className={cn(
            "round-progress absolute inset-x-0 -bottom-px h-0.5 rounded-none bg-transparent",
            timerTone === "is-warn" && "[&_[data-slot=progress-indicator]]:bg-gold",
            timerTone === "is-danger" && "[&_[data-slot=progress-indicator]]:bg-destructive",
          )}
          aria-hidden="true"
        />
      </div>

      {holdActive ? (
        <div
          className="round-banner pilot-hold flex flex-none flex-wrap items-center gap-x-2 gap-y-1 border border-warning/30 bg-gold-soft px-3 py-2 text-[12px] text-warning"
          data-testid="pilot-hold-banner"
        >
          <Hand className="size-3.5 shrink-0" aria-hidden="true" />
          <strong className="font-medium">Pilot disconnected</strong>
          <span className="tabular-nums">seat held for {holdRemainingS}s</span>
          <span className="text-muted-foreground">Reload to reclaim.</span>
        </div>
      ) : null}

      {canTakeOver ? (
        <div className="round-banner take-over-banner flex flex-none flex-wrap items-center gap-3 border border-gold/40 bg-gold-soft px-3 py-2">
          <Hand className="size-3.5 text-gold-foreground" aria-hidden="true" />
          <strong className="text-[12px] font-medium text-gold-foreground">Pilot seat is open.</strong>
          <Button
            size="xs"
            className="ml-auto gap-1.5"
            onClick={takeOver}
            disabled={claiming}
            data-testid="take-over"
          >
            <Hand className="size-3" aria-hidden="true" />
            {claiming ? "Claiming…" : "Take Pilot"}
          </Button>
        </div>
      ) : null}

      <div className="grid min-h-0 flex-1 grid-cols-[minmax(0,1fr)_minmax(330px,370px)] gap-3">
        <div className="photo-panel relative min-h-0 overflow-hidden rounded-xl border border-border bg-[#e8e2d4]">
          <ImageViewer
            url={game.imageUrl}
            width={game.imageMeta?.width}
            height={game.imageMeta?.height}
            loading={game.imagePreparing}
            error={game.imageError}
          />
        </div>

        <div className="round-rail flex min-h-0 flex-col">
          <div className="flex min-h-[200px] flex-1 flex-col">
            <div className="flex flex-none items-center justify-between gap-3">
              <div className="flex min-w-0 items-baseline gap-2">
                <span className="font-data text-[10px] tracking-[0.14em] text-muted-foreground uppercase">Location</span>
                <span className="rail-coords truncate font-data text-[11px] tabular-nums text-foreground/60">
                  {hasPin ? `${lat!.toFixed(3)}, ${lng!.toFixed(3)}` : "No pin"}
                </span>
              </div>
              <Button
                variant="ghost"
                size="icon-xs"
                className="rail-action -mr-1 text-muted-foreground"
                onClick={() => setExpanded((value) => !value)}
                data-testid="map-expand"
                aria-label="Expand map (M)"
                title="Expand map (M)"
              >
                {expanded ? <Minimize2 className="size-3.5" aria-hidden="true" /> : <Maximize2 className="size-3.5" aria-hidden="true" />}
              </Button>
            </div>
            <div className="relative mt-2 min-h-0 flex-1">
              <PinMap
                value={hasPin ? { lat: lat!, lng: lng! } : undefined}
                readOnly={watcher || locked}
                onChange={(next) => game.updateDraft(next)}
                className="round-map h-full w-full [&_.map-hint]:hidden!"
              />
            </div>
          </div>

          <div className="rail-year mt-4 flex-none border-t border-border/70 pt-3">
            <YearSlider
              value={hasYear ? year : undefined}
              onChange={(next) => game.updateDraft({ year: next })}
              disabled={watcher || locked}
            />
          </div>

          <div className="rail-submit mt-4 flex-none">
            <Button
              className={cn("submit-button h-12 w-full gap-2 text-sm font-medium", locked && "is-locked")}
              onClick={submit}
              disabled={!canSubmit}
              data-testid="submit-button"
            >
              {canSubmit ? (
                <Send className="size-4" aria-hidden="true" />
              ) : locked ? (
                <Lock className="size-4" aria-hidden="true" />
              ) : (
                <Eye className="size-4" aria-hidden="true" />
              )}
              {submitLabel}
            </Button>
          </div>
        </div>
      </div>

      <Dialog open={expanded} onOpenChange={setExpanded}>
        <DialogContent
          showCloseButton={false}
          className="map-overlay flex h-[min(92dvh,980px)] w-full max-w-[min(96vw,1500px)] flex-col gap-0 overflow-hidden p-0 sm:max-w-[min(96vw,1500px)]"
          data-testid="map-overlay"
        >
          <DialogHeader className="flex flex-none flex-row items-center justify-between gap-4 border-b border-border/70 px-5 py-3">
            <div className="flex min-w-0 items-baseline gap-3">
              <DialogTitle className="font-display text-2xl font-normal leading-none">Location</DialogTitle>
              <span className="map-overlay-meta font-data text-[11px] tabular-nums text-muted-foreground">
                {hasPin ? `${lat!.toFixed(4)}, ${lng!.toFixed(4)}` : "No pin"}
              </span>
            </div>
            <Button variant="outline" size="sm" onClick={() => setExpanded(false)}>
              Close / Esc
            </Button>
          </DialogHeader>
          <DialogDescription className="sr-only">Expanded map. The photo keeps its zoom while this is open.</DialogDescription>
          <div className="map-overlay-body min-h-0 flex-1 p-3">
            <PinMap
              value={hasPin ? { lat: lat!, lng: lng! } : undefined}
              readOnly={watcher || locked}
              onChange={(next) => game.updateDraft(next)}
              className="expanded-map h-full w-full [&_.map-hint]:hidden!"
            />
          </div>
        </DialogContent>
      </Dialog>
    </main>
  );
}
