import { useCallback, useEffect, useMemo, useState } from "react";
import { useSearchParams } from "react-router-dom";
import {
  ChevronLeft,
  ChevronRight,
  History,
  MapPin,
  Pause,
  Play,
  RefreshCw,
  SkipBack,
  SkipForward,
  Timer,
} from "lucide-react";
import { api, errorMessage } from "../net/api";
import { formatYear } from "../net/format";
import { useInterval } from "../components/hooks";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader } from "@/components/ui/card";
import { Field, FieldLabel, FieldTitle } from "@/components/ui/field";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import { cn } from "@/lib/utils";
import { CardHeading, EmptyState, LoadingPanel, PageHeader, SCROLL_VIEWPORT_FIX } from "./components";
import { TrackMap, type TrackPoint } from "../map/TrackMap";
import { fetchAdminImage, type AdminImage, type AdminSession, type ReplayEvent } from "./types";
import { eventTimestamp, replayGuess, replayRound } from "./utils";

interface TeamState {
  lat: number;
  lng: number;
  year?: number;
  submitted: boolean;
}

const GUESS_TYPES = new Set(["pilot_update", "submit", "auto_submit", "auto-submitted"]);

export function Replay() {
  const [params, setParams] = useSearchParams();
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [sessionId, setSessionId] = useState<string | null>(params.get("session"));
  const [round, setRound] = useState<number>(Number(params.get("round") ?? 1) || 1);
  const [events, setEvents] = useState<ReplayEvent[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [cursor, setCursor] = useState(0);
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState(1);
  const [truthImage, setTruthImage] = useState<AdminImage | null>(null);

  useEffect(() => {
    void (async () => {
      try {
        const response = await api<{ sessions: AdminSession[] } | AdminSession[]>("/api/admin/sessions");
        const list = Array.isArray(response) ? response : response.sessions ?? [];
        setSessions(list);
        setSessionId((current) => current ?? list[0]?.id ?? null);
      } catch (err) {
        setError(errorMessage(err));
      }
    })();
  }, []);

  const session = useMemo(() => sessions.find((item) => item.id === sessionId) ?? null, [sessions, sessionId]);

  const totalRounds = session?.rounds?.length ?? 0;

  useEffect(() => {
    if (!session || totalRounds === 0) return;
    if (round < 1 || round > totalRounds) setRound(1);
  }, [session, totalRounds, round]);

  const loadEvents = useCallback(async () => {
    if (!sessionId) return;
    setLoading(true);
    setError(null);
    try {
      const response = await api<{ events: ReplayEvent[] } | ReplayEvent[]>(
        `/api/admin/sessions/${sessionId}/events?round=${round}`,
      );
      const list = Array.isArray(response) ? response : response.events ?? [];
      const sorted = [...list].sort((a, b) => eventTimestamp(a) - eventTimestamp(b) || (a.seq ?? 0) - (b.seq ?? 0));
      const hasRounds = sorted.some((event) => replayRound(event) !== null);
      const filtered = hasRounds ? sorted.filter((event) => replayRound(event) === round) : sorted;
      setEvents(filtered);
      setCursor(filtered.length);
      setPlaying(false);
    } catch (err) {
      setError(errorMessage(err));
      setEvents([]);
    } finally {
      setLoading(false);
    }
  }, [sessionId, round]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  useEffect(() => {
    if (sessionId) {
      params.set("session", sessionId);
      params.set("round", String(round));
      setParams(params, { replace: true });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sessionId, round]);

  const roundMeta = session?.rounds?.find((item) => item.round === round);
  const imageId = roundMeta?.image_id ?? roundMeta?.image?.id;

  useEffect(() => {
    if (!imageId) {
      setTruthImage(null);
      return;
    }
    let cancelled = false;
    void (async () => {
      try {
        const image = await fetchAdminImage(imageId);
        if (!cancelled) setTruthImage(image);
      } catch {
        if (!cancelled) setTruthImage(null);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [imageId]);

  useInterval(
    () => {
      setCursor((current) => {
        if (current >= events.length) {
          setPlaying(false);
          return current;
        }
        return current + 1;
      });
    },
    playing ? Math.max(120, 900 / speed) : null,
  );

  const teamStates = useMemo(() => {
    const map = new Map<string, TeamState>();
    for (let i = 0; i < Math.min(cursor, events.length); i += 1) {
      const event = events[i];
      if (!GUESS_TYPES.has(event.type) || !event.team_id) continue;
      const guess = replayGuess(event);
      if (guess.lat === undefined || guess.lng === undefined) continue;
      const submitted = event.type !== "pilot_update";
      const previous = map.get(event.team_id);
      map.set(event.team_id, {
        lat: guess.lat,
        lng: guess.lng,
        year: guess.year ?? previous?.year,
        submitted: submitted || previous?.submitted || false,
      });
    }
    return map;
  }, [events, cursor]);

  const points = useMemo<TrackPoint[]>(
    () =>
      [...teamStates.entries()].map(([teamId, state]) => ({
        id: teamId,
        label: teamId.replace(/^team-/, "T"),
        lat: state.lat,
        lng: state.lng,
        year: state.year,
        submitted: state.submitted,
      })),
    [teamStates],
  );

  const truth = useMemo(() => {
    if (truthImage?.true_lat != null && truthImage.true_lng != null) {
      return {
        lat: truthImage.true_lat,
        lng: truthImage.true_lng,
        year: truthImage.true_year,
        place: truthImage.place_name,
      };
    }
    for (const event of events) {
      if (!event.type.includes("reveal")) continue;
      const payload = (event.payload ?? {}) as Record<string, unknown>;
      const t = payload.truth as { lat?: number; lng?: number; year?: number; place_name?: string } | undefined;
      if (t && typeof t.lat === "number" && typeof t.lng === "number") {
        return { lat: t.lat, lng: t.lng, year: t.year, place: t.place_name };
      }
    }
    return null;
  }, [truthImage, events]);

  const currentEvent = cursor > 0 ? events[Math.min(cursor, events.length) - 1] : null;

  return (
    <div>
      <PageHeader
        eyebrow="07 · Replay"
        title="Session Replay"
        subtitle="Step chronologically through logged pilot updates and submissions alongside the truth."
        actions={
          <Button variant="outline" onClick={() => void loadEvents()} disabled={!sessionId || loading}>
            <RefreshCw className={cn("size-4", loading && "animate-spin")} aria-hidden="true" />
            Reload events
          </Button>
        }
      />

      <Card className="replay-controls mb-6">
        <CardContent className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_170px_minmax(0,1.2fr)] lg:items-end">
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_140px]">
            <Field>
              <FieldLabel htmlFor="replay-session">Session</FieldLabel>
              <Select
                value={sessionId ?? ""}
                onValueChange={(value) => {
                  setSessionId(value || null);
                  setRound(1);
                }}
              >
                <SelectTrigger id="replay-session" className="w-full">
                  <SelectValue placeholder="Select session…" />
                </SelectTrigger>
                <SelectContent>
                  {sessions.length === 0 ? (
                    <SelectItem value="none" disabled>
                      No sessions
                    </SelectItem>
                  ) : (
                    sessions.map((item) => (
                      <SelectItem key={item.id} value={item.id}>
                        {item.title}
                      </SelectItem>
                    ))
                  )}
                </SelectContent>
              </Select>
            </Field>
            <Field>
              <FieldLabel htmlFor="replay-round">Round</FieldLabel>
              <Select value={String(round)} onValueChange={(value) => setRound(Number(value))}>
                <SelectTrigger id="replay-round" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  {Array.from({ length: Math.max(1, totalRounds) }, (_, index) => index + 1).map((value) => (
                    <SelectItem key={value} value={String(value)}>
                      Round {value}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </Field>
          </div>

          <Field>
            <FieldTitle>Transport</FieldTitle>
            <div className="flex items-center gap-1">
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setCursor(0)}
                disabled={events.length === 0}
                aria-label="First event"
              >
                <SkipBack aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setCursor((current) => Math.max(0, current - 1))}
                disabled={cursor === 0}
                aria-label="Previous event"
              >
                <ChevronLeft aria-hidden="true" />
              </Button>
              <Button
                size="sm"
                onClick={() => {
                  if (cursor >= events.length) setCursor(0);
                  setPlaying((value) => !value);
                }}
                disabled={events.length === 0}
              >
                {playing ? <Pause aria-hidden="true" /> : <Play aria-hidden="true" />}
                {playing ? "Pause" : "Play"}
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setCursor((current) => Math.min(events.length, current + 1))}
                disabled={cursor >= events.length}
                aria-label="Next event"
              >
                <ChevronRight aria-hidden="true" />
              </Button>
              <Button
                variant="outline"
                size="icon-sm"
                onClick={() => setCursor(events.length)}
                disabled={events.length === 0}
                aria-label="Last event"
              >
                <SkipForward aria-hidden="true" />
              </Button>
            </div>
          </Field>

          <div className="flex items-end gap-3">
            <Field className="min-w-0 flex-1">
              <div className="flex items-center justify-between gap-2">
                <FieldTitle>Timeline</FieldTitle>
                <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                  {String(cursor).padStart(3, "0")} / {String(events.length).padStart(3, "0")} events
                </span>
              </div>
              <Slider
                id="replay-timeline"
                className="mt-3"
                min={0}
                max={Math.max(1, events.length)}
                step={1}
                value={[Math.min(cursor, events.length)]}
                disabled={events.length === 0}
                onValueChange={([value]) => {
                  setPlaying(false);
                  setCursor(value);
                }}
                aria-label="Replay timeline"
              />
            </Field>
            <Field className="w-20 shrink-0">
              <FieldLabel htmlFor="replay-speed">Speed</FieldLabel>
              <Select value={String(speed)} onValueChange={(value) => setSpeed(Number(value))}>
                <SelectTrigger id="replay-speed" className="w-full">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="0.5">0.5×</SelectItem>
                  <SelectItem value="1">1×</SelectItem>
                  <SelectItem value="2">2×</SelectItem>
                </SelectContent>
              </Select>
            </Field>
          </div>
        </CardContent>
      </Card>

      {error ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      {loading ? (
        <LoadingPanel label="Loading replay events…" />
      ) : (
        <div className="replay-grid grid gap-6 xl:grid-cols-12">
          <Card className="replay-map-card xl:col-span-7">
            <CardHeader className="border-b">
              <CardHeading
                eyebrow="Map state"
                title="Guess positions"
                actions={
                  <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                    {points.length} teams · {truth ? "truth loaded" : "truth unavailable"}
                  </span>
                }
              />
            </CardHeader>
            <CardContent>
              <div className="replay-map-matte overflow-hidden rounded-xl border border-border/80 bg-[#ebe5d7]">
                <TrackMap truth={truth} points={points} className="replay-map h-[420px] w-full" />
              </div>
              {truth ? (
                <div className="truth-strip mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg bg-foreground px-4 py-3 text-background">
                  <span className="flex items-center gap-2 text-sm">
                    <MapPin className="size-4 text-gold" aria-hidden="true" />
                    <strong className="font-data tabular-nums">{formatYear(truth.year ?? 0)}</strong>
                    <span className="text-background/40">·</span>
                    <span className="truncate">{truth.place ?? "Truth location"}</span>
                  </span>
                  <span className="font-data text-[10px] uppercase tracking-[0.06em] text-background/60">
                    {truth.lat.toFixed(4)}, {truth.lng.toFixed(4)}
                  </span>
                </div>
              ) : null}
            </CardContent>
          </Card>

          <Card className="replay-events xl:col-span-5">
            <CardHeader className="border-b">
              <CardHeading
                eyebrow="Event ledger"
                title="Chronology"
                actions={
                  <Badge variant="outline" className="gap-1.5 font-data text-[10px] uppercase tracking-[0.04em]">
                    <Timer className="size-3 text-muted-foreground" aria-hidden="true" />
                    {currentEvent ? currentEvent.type : "no event selected"}
                  </Badge>
                }
              />
            </CardHeader>
            <CardContent className="px-0">
              {events.length === 0 ? (
                <div className="px-4 pb-2">
                  <EmptyState
                    icon={History}
                    title="No events for this round."
                    description="Played rounds persist immutable pilot updates and submits."
                  />
                </div>
              ) : (
                <ScrollArea className={cn("h-[480px]", SCROLL_VIEWPORT_FIX)}>
                  <div className="relative space-y-1 px-4 py-3 pl-10 before:absolute before:bottom-4 before:left-[1.42rem] before:top-4 before:w-px before:bg-border">
                    {events.map((event, index) => {
                      const past = index < cursor;
                      const current = index === cursor - 1;
                      const guess = replayGuess(event);
                      return (
                        <button
                          key={`${event.id}-${index}`}
                          className={cn(
                            "event-row relative w-full rounded-md border border-transparent px-2.5 py-2 text-left transition-colors hover:bg-muted/60",
                            current && "is-current border-primary/20 bg-accent/70",
                            past && !current && "is-past",
                          )}
                          onClick={() => {
                            setPlaying(false);
                            setCursor(index + 1);
                          }}
                        >
                          <span
                            className={cn(
                              "absolute -left-[1.42rem] top-3 z-10 size-2 rounded-full ring-4 ring-card",
                              current ? "bg-gold" : past ? "bg-primary" : "bg-border",
                            )}
                            aria-hidden="true"
                          />
                          <span className="grid grid-cols-[4.5rem_minmax(0,1fr)] items-baseline gap-2">
                            <span className="event-time font-data text-[10px] tabular-nums text-muted-foreground">
                              {new Date(eventTimestamp(event)).toLocaleTimeString("en-US")}
                            </span>
                            <span className="event-type truncate font-data text-[10px] uppercase tracking-[0.06em] text-foreground">
                              {event.type}
                            </span>
                          </span>
                          <span className="mt-0.5 flex items-baseline justify-between gap-2">
                            <span className="event-team truncate font-data text-[9px] uppercase tracking-[0.04em] text-muted-foreground">
                              {event.team_id ?? event.client_id ?? ""}
                            </span>
                            <span className="event-payload font-data text-[10px] tabular-nums text-muted-foreground">
                              {guess.lat !== undefined
                                ? `${guess.lat.toFixed(3)}, ${guess.lng?.toFixed(3)}${
                                    guess.year ? ` · ${formatYear(guess.year)}` : ""
                                  }`
                                : ""}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </ScrollArea>
              )}
            </CardContent>
          </Card>
        </div>
      )}
    </div>
  );
}
