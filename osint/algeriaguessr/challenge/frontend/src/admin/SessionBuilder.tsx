import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  ArrowDown,
  ArrowUp,
  CalendarRange,
  ImagePlus,
  Inbox,
  Play,
  Plus,
  Save,
  Search,
  Send,
  Trash2,
} from "lucide-react";
import { api, ApiError, errorMessage } from "../net/api";
import { ROUND_DURATION_MAX_S, ROUND_DURATION_MIN_S, DEFAULT_ROUND_DURATION_S } from "../contracts/constants";
import { continentLabelForCountry, countryName } from "../contracts/countries";
import { formatMultiplier } from "../net/format";
import { Modal } from "../components/Modal";
import { ToastHost, useToasts } from "../components/Toasts";
import { SessionStatusPill } from "../components/StatusPill";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldDescription, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from "@/components/ui/table";
import { cn } from "@/lib/utils";
import { AdminImageThumb, EmptyState, PageHeader, SCROLL_VIEWPORT_FIX, SkeletonRows } from "./components";
import type { AdminImage, AdminSession } from "./types";

interface RoundDraft {
  image_id: string;
  duration_s: number;
  multiplier: number;
  image?: AdminImage;
}

interface SessionDraft {
  title: string;
  ctf_budget: string;
  rounds: RoundDraft[];
}

function draftFrom(session: AdminSession): SessionDraft {
  return {
    title: session.title,
    ctf_budget: String(session.ctf_budget),
    rounds: (session.rounds ?? []).map((round) => ({
      image_id: round.image_id,
      duration_s: round.duration_s,
      multiplier: round.multiplier,
      image: round.image ? ({ ...(round.image as AdminImage), id: round.image.id ?? round.image_id }) : undefined,
    })),
  };
}

const emptyDraft = (): SessionDraft => ({ title: "", ctf_budget: "150", rounds: [] });

export function SessionBuilder() {
  const toasts = useToasts();
  const [sessions, setSessions] = useState<AdminSession[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [draft, setDraft] = useState<SessionDraft>(emptyDraft);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [readyImages, setReadyImages] = useState<AdminImage[]>([]);
  const [pickerOpen, setPickerOpen] = useState(false);
  const [pickerQuery, setPickerQuery] = useState("");
  const [pickerError, setPickerError] = useState<string | null>(null);

  const selected = useMemo(
    () => sessions.find((session) => session.id === selectedId) ?? null,
    [sessions, selectedId],
  );
  const isDraft = !selected || selected.state === "DRAFT";

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await api<{ sessions: AdminSession[] } | AdminSession[]>("/api/admin/sessions");
      const list = Array.isArray(response) ? response : response.sessions ?? [];
      setSessions(list);
      setSelectedId((current) => current ?? list[0]?.id ?? null);
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  const loadReady = useCallback(async () => {
    try {
      const response = await api<{ images: AdminImage[] }>("/api/admin/images?status=READY");
      setReadyImages(response.images ?? []);
    } catch (err) {
      setPickerError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
    void loadReady();
  }, [load, loadReady]);

  useEffect(() => {
    if (selected) {
      setDraft(draftFrom(selected));
      setReason("");
    } else {
      setDraft(emptyDraft());
    }
  }, [selected]);

  const mergeImage = useCallback(
    (imageId: string): AdminImage | undefined => readyImages.find((image) => image.id === imageId),
    [readyImages],
  );

  useEffect(() => {
    setDraft((prev) => ({
      ...prev,
      rounds: prev.rounds.map((round) => ({ ...round, image: round.image ?? mergeImage(round.image_id) })),
    }));
  }, [mergeImage]);

  const readyById = useMemo(() => new Map(readyImages.map((image) => [image.id, image])), [readyImages]);

  function startNew() {
    setSelectedId(null);
    setDraft(emptyDraft());
    setReason("");
  }

  function addRound(image: AdminImage) {
    setDraft((prev) => ({
      ...prev,
      rounds: [
        ...prev.rounds,
        { image_id: image.id, duration_s: DEFAULT_ROUND_DURATION_S, multiplier: 1, image },
      ],
    }));
    setPickerOpen(false);
    setPickerQuery("");
  }

  function updateRound(index: number, patch: Partial<RoundDraft>) {
    setDraft((prev) => ({
      ...prev,
      rounds: prev.rounds.map((round, i) => (i === index ? { ...round, ...patch } : round)),
    }));
  }

  function moveRound(index: number, direction: -1 | 1) {
    setDraft((prev) => {
      const next = [...prev.rounds];
      const target = index + direction;
      if (target < 0 || target >= next.length) return prev;
      [next[index], next[target]] = [next[target], next[index]];
      return { ...prev, rounds: next };
    });
  }

  function removeRound(index: number) {
    setDraft((prev) => ({ ...prev, rounds: prev.rounds.filter((_, i) => i !== index) }));
  }

  function validateForSave(requireRounds: boolean): string | null {
    if (!draft.title.trim()) return "Session title is required.";
    const budget = Number(draft.ctf_budget);
    if (!Number.isInteger(budget) || budget <= 0) return "CTF budget must be a positive integer.";
    if (requireRounds && draft.rounds.length === 0) return "Add at least one READY image before publishing.";
    for (const [index, round] of draft.rounds.entries()) {
      if (!Number.isInteger(round.duration_s) || round.duration_s < ROUND_DURATION_MIN_S || round.duration_s > ROUND_DURATION_MAX_S) {
        return `Round ${index + 1}: duration must be ${ROUND_DURATION_MIN_S}–${ROUND_DURATION_MAX_S} seconds.`;
      }
      if (![1, 1.5, 2].includes(round.multiplier)) return `Round ${index + 1}: pick a valid multiplier.`;
    }
    if (new Set(draft.rounds.map((round) => round.image_id)).size !== draft.rounds.length) {
      return "Each READY image may appear only once in a session.";
    }
    return null;
  }

  async function save() {
    const validation = validateForSave(true);
    if (validation) {
      toasts.push("error", "Cannot save", validation);
      return;
    }
    if (!reason.trim()) {
      toasts.push("error", "Reason required", "Every admin mutation writes a reason to the audit log.");
      return;
    }
    setBusy(true);
    try {
      const payload = {
        title: draft.title.trim(),
        ctf_budget: Number(draft.ctf_budget),
        rounds: draft.rounds.map((round) => ({
          image_id: round.image_id,
          duration_s: round.duration_s,
          multiplier: round.multiplier,
        })),
        reason: reason.trim(),
      };
      if (!selected) {
        const created = await api<{ session?: AdminSession } & Partial<AdminSession>>("/api/admin/sessions", {
          method: "POST",
          body: JSON.stringify({ title: payload.title, ctf_budget: payload.ctf_budget, reason: payload.reason }),
        });
        const id = created.session?.id ?? (created.id as string | undefined);
        if (!id) throw new Error("The server did not return the new session id");
        // The create endpoint accepts only title/budget. Persist the rounds
        // immediately, before reloading, so the local draft is never lost.
        await api(`/api/admin/sessions/${id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        setSelectedId(id);
        await load();
        toasts.push("success", "Draft created", "Rounds saved. Publish when the round list is final.");
      } else {
        await api(`/api/admin/sessions/${selected.id}`, {
          method: "PUT",
          body: JSON.stringify(payload),
        });
        await load();
        toasts.push("success", "Draft saved", "The session stays in DRAFT until you publish it.");
      }
      setReason("");
    } catch (err) {
      toasts.push("error", "Save failed", err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function publish() {
    if (!selected) return;
    if (!reason.trim()) {
      toasts.push("error", "Reason required", "Every admin mutation writes a reason to the audit log.");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/admin/sessions/${selected.id}/publish`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      await load();
      setReason("");
      toasts.push("success", "Published to LOBBY", "Teams can see the session schedule now.");
    } catch (err) {
      toasts.push("error", "Publish failed", err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  async function startNow() {
    if (!selected) return;
    if (!reason.trim()) {
      toasts.push("error", "Reason required", "Every admin mutation writes a reason to the audit log.");
      return;
    }
    setBusy(true);
    try {
      await api(`/api/admin/sessions/${selected.id}/start`, {
        method: "POST",
        body: JSON.stringify({ reason: reason.trim() }),
      });
      await load();
      toasts.push("success", "Session starting", "The 10-second countdown is live.");
    } catch (err) {
      toasts.push("error", "Start failed", err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setBusy(false);
    }
  }

  const filteredReady = readyImages.filter((image) => {
    const q = pickerQuery.trim().toLowerCase();
    if (!q) return true;
    return `${image.place_name} ${image.author} ${image.id}`.toLowerCase().includes(q);
  });

  return (
    <div>
      <PageHeader
        eyebrow="03 · Sessions"
        title="Sessions"
        subtitle="Create DRAFT sessions, order READY images, tune per-round timers and multipliers, then publish to the lobby."
        actions={
          <>
            <Button variant="outline" onClick={startNew}>
              <Plus aria-hidden="true" />
              New session
            </Button>
            <Button asChild variant="ghost">
              <Link to="/admin/director">Live Director</Link>
            </Button>
          </>
        }
      />

      {error ? (
        <Alert variant="destructive" className="mb-4">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      ) : null}

      <div className="builder-grid grid items-start gap-6 xl:grid-cols-[300px_minmax(0,1fr)]">
        <Card className="session-index overflow-hidden [--card-spacing:0px] xl:sticky xl:top-20">
          <div className="flex items-center justify-between gap-2 border-b border-border/80 px-4 py-3">
            <div>
              <span className="block font-data text-[10px] uppercase tracking-[0.14em] text-primary">
                Session index
              </span>
              <p className="mt-0.5 text-xs text-muted-foreground">
                {sessions.length} {sessions.length === 1 ? "document" : "documents"}
              </p>
            </div>
            <Badge variant="secondary" className="font-data text-[10px] tabular-nums">
              {sessions.length}
            </Badge>
          </div>
          <div className="p-2">
            {loading ? (
              <SkeletonRows rows={4} />
            ) : sessions.length === 0 ? (
              <div className="p-2">
                <EmptyState
                  icon={CalendarRange}
                  title="No sessions yet."
                  description="Create the first DRAFT session to start building."
                />
              </div>
            ) : (
              <div className="session-list space-y-1">
                {sessions.map((session) => {
                  const active = session.id === selectedId;
                  return (
                    <button
                      key={session.id}
                      className={cn(
                        "session-item relative w-full rounded-lg border border-transparent px-3 py-2.5 text-left transition-colors hover:border-border/70 hover:bg-muted/50",
                        active && "is-active border-primary/20 bg-accent/70 shadow-sm",
                      )}
                      onClick={() => setSelectedId(session.id)}
                    >
                      {active ? (
                        <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-primary" aria-hidden="true" />
                      ) : null}
                      <span className="session-item-title flex items-start justify-between gap-2">
                        <strong className="min-w-0 flex-1 truncate text-[13px] font-medium leading-snug">
                          {session.title}
                        </strong>
                        <SessionStatusPill state={session.state} />
                      </span>
                      <span className="session-item-meta mt-1 block font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                        {session.ctf_budget} pts · {session.rounds?.length ?? 0}{" "}
                        {(session.rounds?.length ?? 0) === 1 ? "round" : "rounds"}
                        {session.state !== "DRAFT" && session.current_round
                          ? ` · round ${session.current_round}/${session.rounds?.length ?? 0}`
                          : ""}
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </Card>

        <Card className="builder-editor overflow-visible [--card-spacing:0px]">
          <div className="flex flex-wrap items-start justify-between gap-3 border-b border-border/80 px-5 py-4">
            <div className="min-w-0">
              <span className="font-data text-[10px] uppercase tracking-[0.16em] text-primary">Session document</span>
              <h2 className="mt-1 font-display text-[2rem] leading-tight tracking-[-0.02em] text-foreground">
                {selected ? selected.title : "New session"}
              </h2>
              <div className="mt-1.5 flex items-center gap-2">
                {selected ? (
                  <SessionStatusPill state={selected.state} />
                ) : (
                  <Badge variant="outline" className="font-data text-[10px] uppercase tracking-[0.06em]">
                    Draft
                  </Badge>
                )}
                <span className="font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
                  {selected
                    ? selected.state === "DRAFT"
                      ? "unlocked · editable"
                      : `locked · ${selected.state.toLowerCase()}`
                    : "unnumbered draft"}
                </span>
              </div>
            </div>
            <span className="font-data text-[10px] uppercase tracking-[0.08em] text-muted-foreground">
              {draft.rounds.length} {draft.rounds.length === 1 ? "round" : "rounds"} / {selected?.rounds?.length ?? 0} saved
            </span>
          </div>

          <div className="space-y-6 px-5 py-5">
            <div className="grid gap-4 md:grid-cols-2">
              <Field>
                <FieldLabel htmlFor="session-title">Title</FieldLabel>
                <Input
                  id="session-title"
                  value={draft.title}
                  disabled={!isDraft || busy}
                  onChange={(event) => setDraft((prev) => ({ ...prev, title: event.target.value }))}
                  placeholder="Session 1 · Evening"
                />
              </Field>
              <Field>
                <FieldLabel htmlFor="session-budget">CTF budget</FieldLabel>
                <Input
                  id="session-budget"
                  className="font-data"
                  inputMode="numeric"
                  value={draft.ctf_budget}
                  disabled={!isDraft || busy}
                  onChange={(event) =>
                    setDraft((prev) => ({ ...prev, ctf_budget: event.target.value.replace(/[^\d]/g, "") }))
                  }
                />
                <FieldDescription>Converted from weighted round scores (0–500 total).</FieldDescription>
              </Field>
              <Field className="md:col-span-2">
                <FieldLabel htmlFor="session-reason">Audit reason (required for every save/publish/start)</FieldLabel>
                <Input
                  id="session-reason"
                  value={reason}
                  onChange={(event) => setReason(event.target.value)}
                  placeholder="e.g. Added rounds for Friday evening session"
                  disabled={busy}
                />
              </Field>
            </div>

            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <span className="font-data text-[10px] uppercase tracking-[0.16em] text-primary">Round sequence</span>
                <h3 className="mt-1 text-[15px] font-semibold tracking-tight">Round table</h3>
              </div>
              <div className="flex items-center gap-2">
                <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                  {draft.rounds.length} {draft.rounds.length === 1 ? "round" : "rounds"}
                </span>
                {isDraft ? (
                  <Button variant="outline" size="sm" onClick={() => setPickerOpen(true)} disabled={busy}>
                    <ImagePlus aria-hidden="true" />
                    Add READY image
                  </Button>
                ) : null}
              </div>
            </div>

            {draft.rounds.length === 0 ? (
              <EmptyState
                icon={Inbox}
                title="No rounds yet."
                description="Add READY images from the verified pool; each round gets its own timer and multiplier."
              />
            ) : (
              <div className="overflow-hidden rounded-xl border border-border/80">
                <Table>
                  <TableHeader>
                    <TableRow>
                      <TableHead className="w-10 pl-4">#</TableHead>
                      <TableHead>Image</TableHead>
                      <TableHead>Country</TableHead>
                      <TableHead>Seconds</TableHead>
                      <TableHead>×</TableHead>
                      <TableHead className="pr-4 text-right">Order</TableHead>
                    </TableRow>
                  </TableHeader>
                  <TableBody>
                    {draft.rounds.map((round, index) => {
                      const image = round.image ?? readyById.get(round.image_id);
                      return (
                        <TableRow key={`${round.image_id}-${index}`} className="round-item">
                          <TableCell className="pl-4 font-data text-[11px] tabular-nums text-muted-foreground">
                            {String(index + 1).padStart(2, "0")}
                          </TableCell>
                          <TableCell>
                            <div className="flex items-center gap-2.5">
                              <span className="h-10 w-14 shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted">
                                {image ? (
                                  <AdminImageThumb image={image} kind="thumb" className="h-full w-full object-cover" />
                                ) : (
                                  <span className="thumb-fallback grid h-full w-full place-items-center font-data text-[10px] text-muted-foreground">
                                    ?
                                  </span>
                                )}
                              </span>
                              <span className="min-w-0">
                                <strong className="block max-w-[22rem] truncate text-[13px] font-medium">
                                  {image?.place_name ?? round.image_id.slice(0, 8)}
                                </strong>
                                <span className="block truncate font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                                  {image
                                    ? `${countryName(image.wilaya)} · ${
                                        continentLabelForCountry(image.wilaya) ?? "Unknown"
                                      } · ${image.difficulty}`
                                    : "Ready image"}
                                </span>
                              </span>
                            </div>
                          </TableCell>
                          <TableCell className="font-data text-[11px] text-muted-foreground">
                            {image ? countryName(image.wilaya) : "—"}
                          </TableCell>
                          <TableCell>
                            <Input
                              className="h-8 w-20 font-data text-[12px]"
                              inputMode="numeric"
                              aria-label={`Round ${index + 1} duration`}
                              value={round.duration_s}
                              disabled={!isDraft || busy}
                              onChange={(event) =>
                                updateRound(index, {
                                  duration_s: Math.max(0, Number(event.target.value.replace(/[^\d]/g, "")) || 0),
                                })
                              }
                            />
                          </TableCell>
                          <TableCell>
                            <Select
                              value={String(round.multiplier)}
                              disabled={!isDraft || busy}
                              onValueChange={(value) => updateRound(index, { multiplier: Number(value) })}
                            >
                              <SelectTrigger
                                className="h-8 w-24 font-data text-[12px]"
                                aria-label={`Round ${index + 1} multiplier`}
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="1">x1</SelectItem>
                                <SelectItem value="1.5">x1.5</SelectItem>
                                <SelectItem value="2">x2</SelectItem>
                              </SelectContent>
                            </Select>
                          </TableCell>
                          <TableCell className="pr-4 text-right">
                            {isDraft ? (
                              <div className="flex items-center justify-end gap-0.5">
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  onClick={() => moveRound(index, -1)}
                                  disabled={index === 0}
                                  aria-label="Move up"
                                >
                                  <ArrowUp aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  onClick={() => moveRound(index, 1)}
                                  disabled={index === draft.rounds.length - 1}
                                  aria-label="Move down"
                                >
                                  <ArrowDown aria-hidden="true" />
                                </Button>
                                <Button
                                  type="button"
                                  variant="ghost"
                                  size="icon-xs"
                                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                                  onClick={() => removeRound(index)}
                                  aria-label="Remove round"
                                >
                                  <Trash2 aria-hidden="true" />
                                </Button>
                              </div>
                            ) : (
                              <span className="font-data text-[12px] tabular-nums">
                                {formatMultiplier(round.multiplier)}
                              </span>
                            )}
                          </TableCell>
                        </TableRow>
                      );
                    })}
                  </TableBody>
                </Table>
              </div>
            )}
          </div>

          <div className="sticky bottom-0 z-20 flex flex-wrap items-center gap-2 rounded-b-xl border-t border-border/80 bg-card/95 px-5 py-3 shadow-[0_-8px_24px_-24px_rgb(17_24_39_/_0.4)] backdrop-blur">
            <span className="hidden text-[11px] leading-snug text-muted-foreground lg:inline">
              Publish requires at least one round · editing locks after LOBBY
            </span>
            <span className="flex-1" />
            {isDraft ? (
              <>
                <Button variant="outline" onClick={() => void save()} disabled={busy}>
                  <Save aria-hidden="true" />
                  {busy ? "Working…" : "Save draft"}
                </Button>
                <Button onClick={() => void publish()} disabled={busy || !selected}>
                  <Send aria-hidden="true" />
                  Publish to lobby
                </Button>
              </>
            ) : null}
            {selected?.state === "LOBBY" ? (
              <Button onClick={() => void startNow()} disabled={busy}>
                <Play aria-hidden="true" />
                Start session
              </Button>
            ) : null}
          </div>
        </Card>
      </div>

      <Modal
        open={pickerOpen}
        title="Add a READY image"
        subtitle="Only approved, metadata-stripped photos can be assigned to a session."
        onClose={() => setPickerOpen(false)}
        size="lg"
      >
        <div className="space-y-3">
          <InputGroup className="h-10">
            <InputGroupAddon>
              <Search aria-hidden="true" />
            </InputGroupAddon>
            <InputGroupInput
              placeholder="Search ready pool by place, author or id…"
              value={pickerQuery}
              onChange={(event) => setPickerQuery(event.target.value)}
              autoFocus
            />
          </InputGroup>
          {pickerError ? (
            <Alert variant="destructive">
              <AlertDescription>{pickerError}</AlertDescription>
            </Alert>
          ) : null}
          {filteredReady.length === 0 ? (
            <EmptyState
              icon={ImagePlus}
              title="No READY images match."
              description="Approve contributions in the Workbench first."
            />
          ) : (
            <ScrollArea className={cn("max-h-[52vh]", SCROLL_VIEWPORT_FIX)}>
              <div className="ready-grid grid gap-2 pr-2 sm:grid-cols-2">
                {filteredReady.map((image) => (
                  <button
                    key={image.id}
                    className="ready-card group overflow-hidden rounded-xl border border-border/80 bg-card text-left transition-all hover:-translate-y-0.5 hover:border-primary/30 hover:shadow-card"
                    onClick={() => addRound(image)}
                  >
                    <AdminImageThumb
                      image={image}
                      kind="thumb"
                      className="h-28 w-full object-cover transition-transform duration-300 group-hover:scale-[1.02]"
                    />
                    <span className="ready-card-body flex items-start justify-between gap-2 p-2.5">
                      <span className="min-w-0">
                        <strong className="block truncate text-[13px] font-medium">{image.place_name}</strong>
                        <span className="block truncate font-data text-[9px] uppercase tracking-[0.06em] text-muted-foreground">
                          {countryName(image.wilaya)} · {image.difficulty} · {image.author}
                        </span>
                      </span>
                      <span className="ready-add font-data text-[10px] uppercase tracking-[0.08em] text-primary">Add</span>
                    </span>
                  </button>
                ))}
              </div>
            </ScrollArea>
          )}
        </div>
      </Modal>

      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
