import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import {
  Check,
  CheckCircle2,
  ExternalLink,
  Flag,
  ImagePlus,
  LocateFixed,
  RefreshCw,
  Search,
  TriangleAlert,
  X,
} from "lucide-react";
import { api, ApiError, errorMessage } from "../net/api";
import { formatDateTime, formatDistance } from "../net/format";
import { haversineKm, isInsideWorld } from "../net/geo";
import { CONTINENT_LABELS, CONTINENT_ORDER, COUNTRIES, COUNTRY_BY_CODE } from "../contracts/countries";
import { Modal } from "../components/Modal";
import { ReasonDialog } from "../components/ReasonDialog";
import { ToastHost, useToasts } from "../components/Toasts";
import { ImageStatusPill } from "../components/StatusPill";
import { PinPickerMap } from "../map/PinPickerMap";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card } from "@/components/ui/card";
import { Field, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { InputGroup, InputGroupAddon, InputGroupInput } from "@/components/ui/input-group";
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from "@/components/ui/resizable";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { cn } from "@/lib/utils";
import {
  AdminImageThumb,
  EmptyState,
  ImageMetaList,
  LoadingPanel,
  PageHeader,
  PoolBalance,
  SCROLL_VIEWPORT_FIX,
  adminImageUrl,
} from "./components";
import {
  exifDate,
  exifGps,
  exifYear,
  fetchAdminImage,
  type AdminImage,
  type AdminAutoFlag,
  type PoolSummary,
} from "./types";
import { flagText } from "../contribute/types";
import { countryLabel, normalizePoolSummary } from "./utils";

type Tab = "PENDING_REVIEW" | "READY";
type ActionKind = "approve" | "reject" | "retire";

const STATUS_SHORT: Record<string, string> = {
  PENDING_REVIEW: "Pending",
  READY: "Ready",
  REJECTED: "Rejected",
  RETIRED: "Retired",
};

const STATUS_TONE: Record<string, string> = {
  PENDING_REVIEW: "border-warning/30 bg-warning/10 text-warning",
  READY: "border-primary/25 bg-primary/10 text-primary",
  REJECTED: "border-destructive/25 bg-destructive/10 text-destructive",
  RETIRED: "border-border bg-secondary text-muted-foreground",
};

interface Corrections {
  lat: string;
  lng: string;
  year: string;
  wilaya: string;
  place_name: string;
  difficulty: string;
}

function correctionsFrom(image: AdminImage | null): Corrections {
  return {
    lat: image?.true_lat != null ? String(image.true_lat) : "",
    lng: image?.true_lng != null ? String(image.true_lng) : "",
    year: image?.true_year != null ? String(image.true_year) : "",
    wilaya: image?.wilaya != null ? String(image.wilaya) : "",
    place_name: image?.place_name ?? "",
    difficulty: image?.difficulty ?? "medium",
  };
}

function numberOrNull(value: string): number | null {
  const trimmed = value.trim();
  if (!trimmed) return null;
  const parsed = Number(trimmed);
  return Number.isFinite(parsed) ? parsed : null;
}

export function Workbench({ adminName }: { adminName: string }) {
  const toasts = useToasts();
  const [tab, setTab] = useState<Tab>("PENDING_REVIEW");
  const [rows, setRows] = useState<AdminImage[]>([]);
  const [rowsLoading, setRowsLoading] = useState(true);
  const [rowsError, setRowsError] = useState<string | null>(null);
  const [pool, setPool] = useState<PoolSummary | null>(null);
  const [poolUnavailable, setPoolUnavailable] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [detail, setDetail] = useState<AdminImage | null>(null);
  const [detailLoading, setDetailLoading] = useState(false);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [corrections, setCorrections] = useState<Corrections>(correctionsFrom(null));
  const [reviewer, setReviewer] = useState(adminName);
  const [query, setQuery] = useState("");
  const [countryCode, setCountryCode] = useState("");
  const [continent, setContinent] = useState("");
  const [action, setAction] = useState<ActionKind | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [duplicates, setDuplicates] = useState<AdminImage[]>([]);
  const [compare, setCompare] = useState<AdminImage | null>(null);

  useEffect(() => {
    setReviewer((previous) => previous || adminName);
  }, [adminName]);

  const loadPool = useCallback(async () => {
    try {
      const response = await api<PoolSummary | Record<string, unknown>>("/api/admin/pool");
      setPool(normalizePoolSummary(response));
      setPoolUnavailable(false);
    } catch {
      setPoolUnavailable(true);
    }
  }, []);

  const loadRows = useCallback(async () => {
    setRowsLoading(true);
    setRowsError(null);
    try {
      const params = new URLSearchParams({ status: tab });
      if (query.trim()) params.set("q", query.trim());
      if (countryCode) params.set("wilaya", countryCode);
      if (continent) params.set("region", continent);
      const response = await api<{ images: AdminImage[] }>(`/api/admin/images?${params.toString()}`);
      const images = response.images ?? [];
      setRows(images);
      setSelectedId((current) => {
        if (current && images.some((image) => image.id === current)) return current;
        return images[0]?.id ?? null;
      });
    } catch (err) {
      setRowsError(errorMessage(err));
    } finally {
      setRowsLoading(false);
    }
  }, [tab, query, countryCode, continent]);

  useEffect(() => {
    void loadRows();
  }, [loadRows]);

  useEffect(() => {
    void loadPool();
  }, [loadPool]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return;
    }
    let cancelled = false;
    setDetailLoading(true);
    setDetailError(null);
    void (async () => {
      try {
        const image = await fetchAdminImage(selectedId);
        if (cancelled) return;
        setDetail(image);
        setCorrections(correctionsFrom(image));
      } catch (err) {
        if (!cancelled) setDetailError(errorMessage(err));
      } finally {
        if (!cancelled) setDetailLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [selectedId]);

  const duplicateIds = useMemo(() => {
    const ids = new Set<string>();
    for (const flag of detail?.auto_flags ?? []) {
      for (const key of ["image_id", "match_image_id"] as const) {
        const value = flag[key];
        if (typeof value === "string" && value && value !== detail?.id) ids.add(value);
      }
    }
    for (const duplicate of detail?.near_duplicates ?? []) {
      if (duplicate.image_id && duplicate.image_id !== detail?.id) ids.add(duplicate.image_id);
    }
    return [...ids].slice(0, 3);
  }, [detail]);

  useEffect(() => {
    if (duplicateIds.length === 0) {
      setDuplicates([]);
      return;
    }
    let cancelled = false;
    void (async () => {
      const results = await Promise.all(duplicateIds.map((id) => fetchAdminImage(id).catch(() => null)));
      if (!cancelled) setDuplicates(results.filter((image): image is AdminImage => image !== null));
    })();
    return () => {
      cancelled = true;
    };
  }, [duplicateIds]);

  const exif = detail ? exifGps(detail) : null;
  const pin = useMemo(() => {
    const lat = numberOrNull(corrections.lat);
    const lng = numberOrNull(corrections.lng);
    return lat !== null && lng !== null ? { lat, lng } : null;
  }, [corrections.lat, corrections.lng]);
  const exifDistance = pin && exif ? haversineKm(pin, exif) * 1000 : null;
  const sameReviewer = Boolean(
    detail && reviewer.trim() && reviewer.trim().toLowerCase() === detail.author.trim().toLowerCase(),
  );

  const setCorrection = <K extends keyof Corrections>(key: K, value: Corrections[K]) => {
    setCorrections((prev) => ({ ...prev, [key]: value }));
  };

  function nextSelection() {
    const index = rows.findIndex((image) => image.id === selectedId);
    const next = rows[index + 1] ?? rows[index - 1] ?? null;
    setSelectedId(next?.id ?? null);
    setDetail(null);
  }

  async function performAction(reason: string) {
    if (!action || !detail) return;
    const name = reviewer.trim();
    if (!name) {
      setActionError("Reviewer name is required (two-eyes verification).");
      return;
    }
    const lat = numberOrNull(corrections.lat);
    const lng = numberOrNull(corrections.lng);
    const year = numberOrNull(corrections.year);
    const wilayaCode = numberOrNull(corrections.wilaya);
    if (action === "approve") {
      if (lat === null || lng === null || !isInsideWorld({ lat, lng })) {
        setActionError("Approved camera pin must be somewhere on Earth.");
        return;
      }
      if (year === null || !Number.isInteger(year)) {
        setActionError("Approved year must be an exact integer.");
        return;
      }
      if (wilayaCode === null || !COUNTRY_BY_CODE.has(wilayaCode)) {
        setActionError("Approved country is required.");
        return;
      }
      if (corrections.place_name.trim().length < 2) {
        setActionError("Place name is required.");
        return;
      }
    }
    setActionBusy(true);
    setActionError(null);
    try {
      if (action === "approve") {
        await api(`/api/admin/images/${detail.id}/approve`, {
          method: "POST",
          body: JSON.stringify({
            admin_name: name,
            reason: reason.trim() || undefined,
            true_lat: lat,
            true_lng: lng,
            true_year: year,
            wilaya: wilayaCode,
            place_name: corrections.place_name.trim(),
            difficulty: corrections.difficulty,
          }),
        });
        toasts.push("success", "Approved → READY", "Metadata stripped, served image and thumbnail generated.");
      } else if (action === "reject") {
        await api(`/api/admin/images/${detail.id}/reject`, {
          method: "POST",
          body: JSON.stringify({ admin_name: name, note: reason }),
        });
        toasts.push("info", "Rejected", "The author sees your note in /contribute.");
      } else {
        await api(`/api/admin/images/${detail.id}/retire`, {
          method: "POST",
          body: JSON.stringify({ admin_name: name, reason }),
        });
        toasts.push("info", "Image retired", "It can no longer be assigned to a session.");
      }
      setAction(null);
      if (action !== "retire") nextSelection();
      await loadRows();
      await loadPool();
    } catch (err) {
      setActionError(err instanceof ApiError ? err.message : errorMessage(err));
    } finally {
      setActionBusy(false);
    }
  }

  const actionCopy: Record<ActionKind, { title: string; description: string; confirm: string; tone: "primary" | "danger" | "warn" }> = {
    approve: {
      title: "Approve photo",
      description: "Strip every metadata field, generate the encrypted served image and make this photo READY for the Session Builder.",
      confirm: "Approve → READY",
      tone: "primary",
    },
    reject: {
      title: "Reject photo",
      description: "The mandatory note is shown to the author in My Submissions.",
      confirm: "Reject with note",
      tone: "danger",
    },
    retire: {
      title: "Retire image",
      description: "Ready images can be retired at any time; the reason is audited.",
      confirm: "Retire image",
      tone: "warn",
    },
  };

  return (
    <div className="workbench">
      <PageHeader
        eyebrow="02 · Workbench"
        title="Verification Workbench"
        subtitle="Inspect contributed photos, compare EXIF against the typed camera pin, fix small errors, then approve or reject."
        actions={
          <>
            <Button variant="outline" onClick={() => void loadRows()} disabled={rowsLoading}>
              <RefreshCw className={cn("size-4", rowsLoading && "animate-spin")} aria-hidden="true" />
              Refresh queue
            </Button>
            <Button asChild variant="ghost">
              <Link to="/admin/sessions">Session Builder</Link>
            </Button>
          </>
        }
      />

      <PoolBalance pool={pool} unavailable={poolUnavailable && !pool} />

      <div className="mt-4 h-[calc(100svh-23rem)] min-h-[480px]">
        <ResizablePanelGroup orientation="horizontal" className="h-full min-h-0">
          <ResizablePanel defaultSize="28" minSize="23" maxSize="42" className="min-w-0">
            <Card className="flex h-full min-h-0 flex-col overflow-hidden [--card-spacing:0px]">
              <div className="shrink-0 space-y-3 border-b border-border/80 p-3">
                <Tabs value={tab} onValueChange={(value) => setTab(value as Tab)} className="w-full">
                  <TabsList className="h-9 w-full">
                    <TabsTrigger value="PENDING_REVIEW" className="segmented-item flex-1">
                      Pending review
                      <span className="font-data text-[10px] tabular-nums text-muted-foreground">
                        {tab === "PENDING_REVIEW" ? rows.length : "—"}
                      </span>
                    </TabsTrigger>
                    <TabsTrigger value="READY" className="segmented-item flex-1">
                      Ready pool
                      <span className="font-data text-[10px] tabular-nums text-muted-foreground">
                        {tab === "READY" ? rows.length : "—"}
                      </span>
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
                <InputGroup className="h-9">
                  <InputGroupAddon>
                    <Search aria-hidden="true" />
                  </InputGroupAddon>
                  <InputGroupInput
                    placeholder="Search place, author, note…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === "Enter") void loadRows();
                    }}
                  />
                </InputGroup>
                <div className="grid grid-cols-2 gap-2">
                  <Select value={countryCode || "all"} onValueChange={(value) => setCountryCode(value === "all" ? "" : value)}>
                    <SelectTrigger className="h-8 w-full" aria-label="Filter by country">
                      <SelectValue placeholder="All countries" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All countries</SelectItem>
                      {COUNTRIES.map((item) => (
                        <SelectItem key={item.code} value={String(item.code)}>
                          {String(item.code).padStart(3, "0")} {item.name}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  <Select value={continent || "all"} onValueChange={(value) => setContinent(value === "all" ? "" : value)}>
                    <SelectTrigger className="h-8 w-full" aria-label="Filter by continent">
                      <SelectValue placeholder="All continents" />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="all">All continents</SelectItem>
                      {CONTINENT_ORDER.map((key) => (
                        <SelectItem key={key} value={CONTINENT_LABELS[key]}>
                          {CONTINENT_LABELS[key]}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>

              {rowsError ? (
                <div className="p-3">
                  <Alert variant="destructive">
                    <AlertDescription>{rowsError}</AlertDescription>
                  </Alert>
                </div>
              ) : null}

              {rowsLoading ? (
                <LoadingPanel label="Loading queue…" />
              ) : rows.length === 0 ? (
                <div className="p-3">
                  <EmptyState
                    icon={tab === "PENDING_REVIEW" ? CheckCircle2 : ImagePlus}
                    title={tab === "PENDING_REVIEW" ? "Queue is clear." : "No READY images yet."}
                    description={
                      tab === "PENDING_REVIEW"
                        ? "New uploads land here instantly."
                        : "Approved photos appear here, ready for a session."
                    }
                  />
                </div>
              ) : (
                <ScrollArea className={cn("min-h-0 flex-1", SCROLL_VIEWPORT_FIX)}>
                  <div className="space-y-1 p-2">
                    {rows.map((row) => {
                      const active = row.id === selectedId;
                      return (
                        <button
                          key={row.id}
                          className={cn(
                            "queue-item group relative flex w-full items-start gap-3 rounded-lg border border-transparent px-2.5 py-2.5 text-left transition-all hover:border-border/70 hover:bg-muted/50",
                            active && "is-active border-primary/20 bg-accent/70 shadow-sm",
                          )}
                          onClick={() => setSelectedId(row.id)}
                        >
                          {active ? (
                            <span className="absolute inset-y-2.5 left-0 w-[3px] rounded-r-full bg-primary" aria-hidden="true" />
                          ) : null}
                          <span className="queue-item-thumb h-14 w-16 shrink-0 overflow-hidden rounded-md border border-border/70 bg-muted">
                            <AdminImageThumb
                              image={row}
                              kind="thumb"
                              className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
                            />
                          </span>
                          <span className="queue-item-body min-w-0 flex-1">
                            <span className="flex items-start justify-between gap-2">
                              <strong className="min-w-0 flex-1 truncate text-[13px] font-medium leading-snug">
                                {row.place_name || "Untitled"}
                              </strong>
                              <Badge
                                variant="outline"
                                className={cn(
                                  "h-4 shrink-0 px-1.5 font-data text-[9px] uppercase tracking-[0.04em]",
                                  STATUS_TONE[row.status] ?? "",
                                )}
                              >
                                {STATUS_SHORT[row.status] ?? row.status}
                              </Badge>
                            </span>
                            <span className="queue-item-meta mt-0.5 block truncate font-data text-[9px] uppercase tracking-[0.08em] text-muted-foreground">
                              {countryLabel(String(row.wilaya))} / {row.author || "unknown"} / {formatDateTime(row.created_at)}
                            </span>
                            <span
                              className={cn(
                                "queue-item-state mt-1 flex items-center gap-1.5 text-[10px]",
                                row.auto_flags?.length ? "text-gold-foreground" : "text-muted-foreground",
                              )}
                            >
                              {row.auto_flags?.length ? (
                                <>
                                  <Flag className="size-3" aria-hidden="true" />
                                  {row.auto_flags.length} flags
                                </>
                              ) : (
                                <>
                                  <Check className="size-3" aria-hidden="true" />
                                  clean
                                </>
                              )}
                            </span>
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </ScrollArea>
              )}
            </Card>
          </ResizablePanel>

          <ResizableHandle withHandle className="mx-2 bg-transparent" />

          <ResizablePanel defaultSize="72" minSize="55" className="min-w-0">
            <Card className="flex h-full min-h-0 flex-col overflow-hidden [--card-spacing:0px]">
              {detailLoading ? (
                <LoadingPanel label="Loading photo…" />
              ) : detailError ? (
                <div className="p-4">
                  <Alert variant="destructive">
                    <AlertDescription>{detailError}</AlertDescription>
                  </Alert>
                </div>
              ) : detail ? (
                <>
                  <div className="flex shrink-0 flex-wrap items-start justify-between gap-3 border-b border-border/80 px-5 py-4">
                    <div className="min-w-0">
                      <span className="font-data text-[10px] uppercase tracking-[0.16em] text-primary">
                        Selected upload
                      </span>
                      <h2 className="mt-1 font-display text-[2rem] leading-tight tracking-[-0.02em] text-foreground">
                        {detail.place_name || "Untitled image"}
                      </h2>
                      <span className="mt-1 block truncate font-data text-[10px] tracking-[0.04em] text-muted-foreground">
                        {detail.id}
                      </span>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <ImageStatusPill status={detail.status} />
                      <Button asChild variant="ghost" size="sm">
                        <a href={adminImageUrl(detail, "raw")} target="_blank" rel="noreferrer">
                          <ExternalLink className="size-3.5" aria-hidden="true" />
                          Open original
                        </a>
                      </Button>
                    </div>
                  </div>

                  <ScrollArea className={cn("min-h-0 flex-1", SCROLL_VIEWPORT_FIX)}>
                    <div className="space-y-5 p-5">
                      <div>
                        <div className="relative flex min-h-[260px] items-center justify-center overflow-hidden rounded-xl border border-border bg-[#ebe5d7] p-3">
                          <AdminImageThumb
                            image={detail}
                            kind="raw"
                            className="max-h-[48vh] w-auto max-w-full rounded-lg object-contain shadow-float"
                            alt={detail.place_name}
                          />
                        </div>
                        <div className="detail-tags mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                          <span>
                            <span className="text-foreground">SHA</span> {detail.id.slice(0, 8)}
                          </span>
                          {detail.perceptual_hash ? (
                            <span title={String(detail.perceptual_hash)}>
                              <span className="text-foreground">pHash</span>{" "}
                              {String(detail.perceptual_hash).slice(0, 12)}
                            </span>
                          ) : null}
                          {detail.source_url ? (
                            <a
                              href={detail.source_url}
                              target="_blank"
                              rel="noreferrer"
                              className="inline-flex items-center gap-1 text-primary hover:underline"
                            >
                              <span className="text-foreground">Source</span> open link
                              <ExternalLink className="size-3" aria-hidden="true" />
                            </a>
                          ) : null}
                        </div>
                      </div>

                      <div className="grid gap-5 lg:grid-cols-2">
                        <section>
                          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                            Metadata
                          </h3>
                          <div className="mt-2 overflow-hidden rounded-lg border border-border/80">
                            <ImageMetaList image={detail} />
                          </div>
                        </section>

                        <section>
                          <div className="flex items-center justify-between gap-2">
                            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                              Flags &amp; evidence
                            </h3>
                            <span className="font-data text-[10px] uppercase tracking-[0.06em] text-muted-foreground">
                              {detail.auto_flags?.length ?? 0} automatic
                            </span>
                          </div>
                          {detail.auto_flags?.length ? (
                            <ul className="mt-2 space-y-1.5">
                              {detail.auto_flags.map((flag: AdminAutoFlag) => (
                                <li
                                  key={flag.code}
                                  className="flex items-start gap-2 rounded-lg border border-border/70 bg-muted/30 p-2"
                                >
                                  <Flag className="mt-0.5 size-3.5 shrink-0 text-gold" aria-hidden="true" />
                                  <span className="min-w-0">
                                    <span className="block font-data text-[10px] uppercase tracking-[0.06em] text-foreground">
                                      {flag.code.replace(/_/g, " ")}
                                    </span>
                                    <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">
                                      {flag.detail ?? flagText(flag)}
                                    </span>
                                  </span>
                                </li>
                              ))}
                            </ul>
                          ) : (
                            <p className="mt-2 text-xs text-muted-foreground">No automatic flags on this upload.</p>
                          )}
                          <h4 className="mt-3 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                            Evidence notes
                          </h4>
                          <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                            {detail.evidence_notes || "No evidence notes."}
                          </p>
                          {detail.reviewer_notes ? (
                            <>
                              <h4 className="mt-3 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                                Previous reviewer note
                              </h4>
                              <p className="mt-1 whitespace-pre-wrap text-xs leading-relaxed text-muted-foreground">
                                {detail.reviewer_notes}
                              </p>
                            </>
                          ) : null}
                          {duplicates.length > 0 ? (
                            <>
                              <h4 className="mt-3 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground">
                                Near-duplicate comparison
                              </h4>
                              <div className="mt-2 grid grid-cols-2 gap-2">
                                <div className="overflow-hidden rounded-lg border border-border/70">
                                  <AdminImageThumb image={detail} kind="thumb" className="h-20 w-full object-cover" />
                                  <span className="block px-2 py-1 font-data text-[9px] uppercase tracking-[0.04em] text-muted-foreground">
                                    This upload
                                  </span>
                                </div>
                                {duplicates.map((duplicate) => (
                                  <button
                                    key={duplicate.id}
                                    className="overflow-hidden rounded-lg border border-border/70 text-left transition-colors hover:border-primary/30 hover:bg-muted/40"
                                    onClick={() => setCompare(duplicate)}
                                  >
                                    <AdminImageThumb
                                      image={duplicate}
                                      kind="thumb"
                                      className="h-20 w-full object-cover"
                                    />
                                    <span className="block truncate px-2 py-1 font-data text-[9px] uppercase tracking-[0.04em] text-muted-foreground">
                                      {duplicate.place_name || duplicate.id.slice(0, 8)}
                                    </span>
                                  </button>
                                ))}
                              </div>
                            </>
                          ) : null}
                        </section>
                      </div>

                      <section className="detail-map">
                        <div className="flex flex-wrap items-end justify-between gap-3">
                          <div>
                            <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                              Camera pin
                            </h3>
                            <p className="mt-0.5 text-xs text-muted-foreground">
                              Click the exact camera position, drag to adjust.
                            </p>
                          </div>
                          {exif ? (
                            <Button
                              variant="ghost"
                              size="sm"
                              onClick={() => {
                                setCorrection("lat", exif.lat.toFixed(6));
                                setCorrection("lng", exif.lng.toFixed(6));
                              }}
                            >
                              <LocateFixed className="size-3.5" aria-hidden="true" />
                              Jump to EXIF
                            </Button>
                          ) : null}
                        </div>
                        <div className="mt-2 overflow-hidden rounded-xl border border-border/80">
                          <PinPickerMap
                            pin={pin}
                            exifPin={exif}
                            onChange={(next) => {
                              setCorrection("lat", next.lat.toFixed(6));
                              setCorrection("lng", next.lng.toFixed(6));
                            }}
                            className="workbench-map h-64 w-full"
                            testId="workbench-map"
                          />
                        </div>
                        <div className="mt-2 flex flex-wrap items-center gap-x-4 gap-y-1 font-data text-[10px] uppercase tracking-[0.04em] text-muted-foreground">
                          <span>{pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : "No typed pin"}</span>
                          {exif ? (
                            <span className={cn(exifDistance !== null && exifDistance > 250 && "text-destructive")}>
                              EXIF {exif.lat.toFixed(4)}, {exif.lng.toFixed(4)}
                              {exifDistance !== null ? ` · ${formatDistance(exifDistance / 1000)}` : ""}
                            </span>
                          ) : (
                            <span>No EXIF GPS</span>
                          )}
                          {exifYear(detail) != null ? (
                            <span>EXIF year {exifYear(detail)}</span>
                          ) : exifDate(detail) ? (
                            <span>EXIF {exifDate(detail)}</span>
                          ) : null}
                        </div>
                      </section>

                      <section>
                        <div className="flex items-center justify-between gap-2">
                          <h3 className="text-xs font-semibold uppercase tracking-[0.08em] text-muted-foreground">
                            Corrections
                          </h3>
                          <Badge variant="outline" className="font-data text-[9px] uppercase tracking-[0.06em]">
                            Editable
                          </Badge>
                        </div>
                        <div className="mt-3 grid gap-4 sm:grid-cols-2">
                          <Field>
                            <FieldLabel htmlFor="corr-lat">Latitude</FieldLabel>
                            <Input
                              id="corr-lat"
                              className="font-data"
                              value={corrections.lat}
                              onChange={(event) => setCorrection("lat", event.target.value)}
                              placeholder="48.8566"
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="corr-lng">Longitude</FieldLabel>
                            <Input
                              id="corr-lng"
                              className="font-data"
                              value={corrections.lng}
                              onChange={(event) => setCorrection("lng", event.target.value)}
                              placeholder="2.3522"
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="corr-year">Exact year</FieldLabel>
                            <Input
                              id="corr-year"
                              className="font-data"
                              inputMode="numeric"
                              value={corrections.year}
                              onChange={(event) => setCorrection("year", event.target.value.replace(/[^\d]/g, ""))}
                              placeholder="1962"
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="corr-wilaya">Country</FieldLabel>
                            <Select
                              value={corrections.wilaya || "none"}
                              onValueChange={(value) => setCorrection("wilaya", value === "none" ? "" : value)}
                            >
                              <SelectTrigger id="corr-wilaya" className="w-full">
                                <SelectValue placeholder="Select…" />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="none">Select…</SelectItem>
                                {COUNTRIES.map((item) => (
                                  <SelectItem key={item.code} value={String(item.code)}>
                                    {String(item.code).padStart(3, "0")} {item.name}
                                  </SelectItem>
                                ))}
                              </SelectContent>
                            </Select>
                          </Field>
                          <Field className="sm:col-span-2">
                            <FieldLabel htmlFor="corr-place">Place name</FieldLabel>
                            <Input
                              id="corr-place"
                              value={corrections.place_name}
                              onChange={(event) => setCorrection("place_name", event.target.value)}
                            />
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="corr-difficulty">Difficulty</FieldLabel>
                            <Select
                              value={corrections.difficulty}
                              onValueChange={(value) => setCorrection("difficulty", value)}
                            >
                              <SelectTrigger id="corr-difficulty" className="w-full">
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="easy">Easy</SelectItem>
                                <SelectItem value="medium">Medium</SelectItem>
                                <SelectItem value="hard">Hard</SelectItem>
                              </SelectContent>
                            </Select>
                          </Field>
                          <Field>
                            <FieldLabel htmlFor="corr-reviewer">Reviewer (second eyes)</FieldLabel>
                            <Input
                              id="corr-reviewer"
                              value={reviewer}
                              onChange={(event) => setReviewer(event.target.value)}
                              placeholder="Organizer name"
                            />
                          </Field>
                        </div>
                        {sameReviewer ? (
                          <Alert variant="destructive" className="mt-3">
                            <TriangleAlert aria-hidden="true" />
                            <AlertDescription>
                              <strong className="text-foreground">Two-eyes warning.</strong> The reviewer name matches
                              the author handle. A different organizer should verify this photo.
                            </AlertDescription>
                          </Alert>
                        ) : null}
                      </section>
                    </div>
                  </ScrollArea>

                  <div className="flex shrink-0 flex-wrap items-center gap-2 border-t border-border/80 bg-muted/30 px-4 py-3">
                    <span className="hidden text-[11px] leading-snug text-muted-foreground lg:inline">
                      Two-eyes review · every decision is audited
                    </span>
                    <span className="flex-1" />
                    <Button variant="ghost" className="text-destructive hover:bg-destructive/10 hover:text-destructive" onClick={() => setAction("reject")}>
                      <X aria-hidden="true" />
                      Reject…
                    </Button>
                    {detail.status === "READY" ? (
                      <Button
                        variant="ghost"
                        className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                        onClick={() => setAction("retire")}
                      >
                        Retire…
                      </Button>
                    ) : null}
                    <Button onClick={() => setAction("approve")}>
                      <Check aria-hidden="true" />
                      Approve → READY
                    </Button>
                  </div>
                </>
              ) : (
                <div className="grid h-full place-items-center p-6">
                  <EmptyState
                    icon={ImagePlus}
                    title="Select a photo from the queue."
                    description="The original, flags and evidence appear here."
                  />
                </div>
              )}
            </Card>
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>

      <ReasonDialog
        open={action !== null}
        title={action ? actionCopy[action].title : ""}
        description={action ? actionCopy[action].description : undefined}
        confirmLabel={action ? actionCopy[action].confirm : "Confirm"}
        tone={action ? actionCopy[action].tone : "primary"}
        requireReason={action !== "approve"}
        reasonLabel={action === "reject" ? "Rejection note (visible to the author)" : "Reason"}
        busy={actionBusy}
        error={actionError}
        onCancel={() => {
          setAction(null);
          setActionError(null);
        }}
        onConfirm={(reason) => void performAction(reason)}
      />

      <Modal open={compare !== null} title="Near-duplicate detail" onClose={() => setCompare(null)} size="md">
        {compare ? (
          <div className="space-y-4">
            <div className="overflow-hidden rounded-xl border border-border/80">
              <AdminImageThumb image={compare} kind="raw" className="max-h-[46vh] w-full object-contain bg-[#ebe5d7]" />
            </div>
            <div className="flex flex-wrap items-end justify-between gap-2">
              <div>
                <strong className="block text-sm font-medium">{compare.place_name}</strong>
                <span className="text-xs text-muted-foreground">
                  {compare.author} · {formatDateTime(compare.created_at)}
                </span>
              </div>
              <span className="font-data text-[10px] tracking-[0.04em] text-muted-foreground">{compare.id}</span>
            </div>
            <p className="text-xs leading-relaxed text-muted-foreground">
              Compare landmarks, framing and metadata with the queued upload. Approving both is allowed only if they are
              genuinely different photos.
            </p>
          </div>
        ) : null}
      </Modal>
      <ToastHost toasts={toasts.toasts} onDismiss={toasts.dismiss} />
    </div>
  );
}
