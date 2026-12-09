import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from "react";
import {
  Camera,
  ChevronDown,
  CircleAlert,
  Crosshair,
  Flag,
  ImagePlus,
  Info,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Upload,
  CheckCircle2,
} from "lucide-react";
import { apiForm, ApiError, errorMessage } from "../net/api";
import {
  IMAGE_MAX_UPLOAD_MB,
  IMAGE_MIN_RAW_EDGE_PX,
  IMAGE_WARN_RAW_EDGE_PX,
  EVIDENCE_MIN_CHARS,
  YEAR_MAX,
  YEAR_MIN,
} from "../contracts/constants";
import { WILAYAS, regionForWilaya, type Region } from "../contracts/wilayas";
import { PinPickerMap } from "../map/PinPickerMap";
import { readImageMeta, type ImageMeta } from "./exif";
import {
  flagText,
  type AutoFlag,
  type Difficulty,
  type SourceType,
  type UploadResponse,
  type UploadedImage,
} from "./types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardAction, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Separator } from "@/components/ui/separator";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { cn } from "@/lib/utils";

const AUTHOR_KEY = "ag_author_handle";
const ACCEPTED_TYPES = /^image\/(jpeg|jpg|png|webp)$/i;
const ACCEPTED_NAME = /\.(jpe?g|png|webp)$/i;
const REGION_LABELS: Record<Region, string> = {
  north: "North",
  highlands: "Highlands",
  kabylie: "Kabylie",
  constantine_area: "Constantine area",
  oran_area: "Oran area",
  south: "South",
  deep_sahara: "Deep Sahara",
};

interface UploadFormProps {
  onUploaded: (image: UploadedImage) => void;
}

interface FormValues {
  author: string;
  true_year: string;
  wilaya: string;
  place_name: string;
  source_type: SourceType;
  source_url: string;
  evidence_notes: string;
  difficulty: Difficulty;
  rights_confirmed: boolean;
}

function initialValues(): FormValues {
  let author = "";
  try {
    author = localStorage.getItem(AUTHOR_KEY) ?? "";
  } catch {
    // storage unavailable
  }
  return {
    author,
    true_year: "",
    wilaya: "",
    place_name: "",
    source_type: "original_photo",
    source_url: "",
    evidence_notes: "",
    difficulty: "medium",
    rights_confirmed: false,
  };
}

function validate(values: FormValues, file: File | null, meta: ImageMeta | null, pin: { lat: number; lng: number } | null) {
  const errors: Record<string, string> = {};
  const author = values.author.trim();
  if (author.length < 2 || author.length > 40) errors.author = "Author handle must be 2–40 characters.";
  if (!file) errors.file = "Choose a JPG, PNG or WebP photo.";
  if (file && !ACCEPTED_TYPES.test(file.type) && !ACCEPTED_NAME.test(file.name)) {
    errors.file = "Only JPG, PNG or WebP photos are accepted.";
  }
  if (file && file.size > IMAGE_MAX_UPLOAD_MB * 1024 * 1024) {
    errors.file = `Photo must be ${IMAGE_MAX_UPLOAD_MB} MB or smaller.`;
  }
  if (meta && meta.longEdge < IMAGE_MIN_RAW_EDGE_PX) {
    errors.file = `Photo long edge is ${meta.longEdge} px — at least ${IMAGE_MIN_RAW_EDGE_PX} px is required.`;
  }
  if (!/^\d{4}$/.test(values.true_year.trim())) {
    errors.true_year = `Enter the exact 4-digit year (${YEAR_MIN}–${YEAR_MAX}).`;
  } else {
    const year = Number(values.true_year);
    if (year < YEAR_MIN || year > YEAR_MAX) errors.true_year = `Year must be between ${YEAR_MIN} and ${YEAR_MAX}.`;
  }
  if (!values.wilaya) errors.wilaya = "Select the wilaya.";
  const place = values.place_name.trim();
  if (place.length < 2 || place.length > 100) errors.place_name = "Place name must be 2–100 characters.";
  if (values.source_type === "internet_hard") {
    if (!/^https?:\/\/\S+$/i.test(values.source_url.trim())) {
      errors.source_url = "A valid http(s) source URL is required for internet finds.";
    }
  }
  if (values.evidence_notes.trim().length < EVIDENCE_MIN_CHARS) {
    errors.evidence_notes = `Evidence notes need at least ${EVIDENCE_MIN_CHARS} characters.`;
  }
  if (!pin) errors.pin = "Click the exact camera position on the map.";
  else if (pin.lat < 18 || pin.lat > 38.5 || pin.lng < -9.5 || pin.lng > 12.5) {
    errors.pin = "The pin must be inside Algeria.";
  }
  if (!values.rights_confirmed) errors.rights_confirmed = "Confirm the rights & safety checklist.";
  return errors;
}

/** A section number + serif title + mono support line, shared by all three cards. */
function SectionHeading({
  number,
  title,
  description,
  action,
}: {
  number: string;
  title: string;
  description: React.ReactNode;
  action?: React.ReactNode;
}) {
  return (
    <CardHeader className="border-b border-border/70 pb-4">
      <div className="flex items-start gap-3">
        <span className="mt-1 font-data text-[10px] tracking-[0.16em] text-muted-foreground">{number}</span>
        <div className="min-w-0">
          <CardTitle className="font-display text-[1.6rem] leading-none font-normal tracking-[-0.02em]">{title}</CardTitle>
          <CardDescription className="mt-1.5 text-xs leading-relaxed">{description}</CardDescription>
        </div>
      </div>
      {action ? <CardAction className="col-start-2 row-span-2 row-start-1 self-start justify-self-end">{action}</CardAction> : null}
    </CardHeader>
  );
}

function ExifRow({ label, value, mono = true }: { label: string; value: React.ReactNode; mono?: boolean }) {
  return (
    <div className="grid grid-cols-[116px_minmax(0,1fr)] gap-3 py-2.5">
      <dt className="font-data text-[9px] tracking-[0.09em] text-muted-foreground uppercase">{label}</dt>
      <dd className={cn("break-words text-xs text-foreground/80", mono && "font-data")}>{value}</dd>
    </div>
  );
}

export function UploadForm({ onUploaded }: UploadFormProps) {
  const [values, setValues] = useState<FormValues>(initialValues);
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState<string | null>(null);
  const [meta, setMeta] = useState<ImageMeta | null>(null);
  const [metaLoading, setMetaLoading] = useState(false);
  const [metaError, setMetaError] = useState<string | null>(null);
  const [pin, setPin] = useState<{ lat: number; lng: number } | null>(null);
  const [focus, setFocus] = useState<({ lat: number; lng: number } & { nonce: number }) | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [banner, setBanner] = useState<string | null>(null);
  const [serverFields, setServerFields] = useState<Record<string, string>>({});
  const [submitting, setSubmitting] = useState(false);
  const [dragging, setDragging] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const previewRef = useRef<string | null>(null);
  const metaSeqRef = useRef(0);

  const region = useMemo(
    () => (values.wilaya ? regionForWilaya(Number(values.wilaya)) : undefined),
    [values.wilaya],
  );

  useEffect(() => {
    return () => {
      if (previewRef.current) URL.revokeObjectURL(previewRef.current);
    };
  }, []);

  const setField = useCallback(<K extends keyof FormValues>(key: K, value: FormValues[K]) => {
    setValues((prev) => ({ ...prev, [key]: value }));
    setErrors((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
    setServerFields((prev) => {
      if (!prev[key]) return prev;
      const next = { ...prev };
      delete next[key];
      return next;
    });
  }, []);

  const acceptFile = useCallback(async (next: File | null) => {
    const seq = ++metaSeqRef.current;
    // Allow re-selecting the same file after a remove or a rejected type.
    if (fileInputRef.current) fileInputRef.current.value = "";
    setFile(next);
    setMeta(null);
    setMetaError(null);
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.file;
      return copy;
    });
    if (previewRef.current) {
      URL.revokeObjectURL(previewRef.current);
      previewRef.current = null;
    }
    if (!next) {
      setPreviewUrl(null);
      return;
    }
    if (!ACCEPTED_TYPES.test(next.type) && !ACCEPTED_NAME.test(next.name)) {
      setPreviewUrl(null);
      setErrors((prev) => ({ ...prev, file: "Only JPG, PNG or WebP photos are accepted." }));
      return;
    }
    if (next.size > IMAGE_MAX_UPLOAD_MB * 1024 * 1024) {
      setPreviewUrl(null);
      setErrors((prev) => ({ ...prev, file: `Photo must be ${IMAGE_MAX_UPLOAD_MB} MB or smaller.` }));
      return;
    }
    const url = URL.createObjectURL(next);
    previewRef.current = url;
    setPreviewUrl(url);
    setMetaLoading(true);
    try {
      const info = await readImageMeta(next);
      if (metaSeqRef.current === seq) setMeta(info);
    } catch (err) {
      if (metaSeqRef.current === seq) {
        setMetaError(err instanceof Error ? err.message : "Could not read the photo");
      }
    } finally {
      if (metaSeqRef.current === seq) setMetaLoading(false);
    }
  }, []);

  const jumpToExif = useCallback(() => {
    if (!meta?.exif.gps) return;
    const next = { lat: meta.exif.gps.lat, lng: meta.exif.gps.lng };
    setPin(next);
    setFocus({ ...next, nonce: Date.now() });
    setErrors((prev) => {
      const copy = { ...prev };
      delete copy.pin;
      return copy;
    });
  }, [meta]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (submitting) return;
    const clientErrors = validate(values, file, meta, pin);
    setErrors(clientErrors);
    setServerFields({});
    setBanner(null);
    if (Object.keys(clientErrors).length > 0) return;
    if (!file || !pin) return;

    const form = new FormData();
    form.set("file", file);
    form.set("author", values.author.trim());
    form.set("true_lat", pin.lat.toFixed(6));
    form.set("true_lng", pin.lng.toFixed(6));
    form.set("true_year", values.true_year.trim());
    form.set("wilaya", values.wilaya);
    form.set("place_name", values.place_name.trim());
    form.set("source_type", values.source_type);
    if (values.source_url.trim()) form.set("source_url", values.source_url.trim());
    form.set("evidence_notes", values.evidence_notes.trim());
    form.set("difficulty", values.difficulty);
    form.set("rights_confirmed", values.rights_confirmed ? "true" : "false");

    setSubmitting(true);
    try {
      const response = await apiForm<UploadResponse>("/api/contribute/images", form);
      try {
        localStorage.setItem(AUTHOR_KEY, values.author.trim());
      } catch {
        // storage unavailable
      }
      onUploaded(response.image);
      setFile(null);
      setMeta(null);
      setPin(null);
      setPreviewUrl(null);
      if (previewRef.current) {
        URL.revokeObjectURL(previewRef.current);
        previewRef.current = null;
      }
      setValues((prev) => ({
        ...initialValues(),
        author: prev.author,
        wilaya: prev.wilaya,
        source_type: "original_photo",
        difficulty: "medium",
      }));
      if (fileInputRef.current) fileInputRef.current.value = "";
    } catch (err) {
      if (err instanceof ApiError) {
        setServerFields(err.fields);
        setBanner(
          err.fields && Object.keys(err.fields).length > 0
            ? "Some fields need attention before this photo can be accepted."
            : errorMessage(err),
        );
      } else {
        setBanner(errorMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  }

  const fieldError = (key: string) => serverFields[key] ?? errors[key];
  const exif = meta?.exif;
  const evidenceLength = values.evidence_notes.trim().length;

  return (
    <form className="contribute-form mt-7" onSubmit={submit} noValidate>
      <div className="workdoc grid grid-cols-1 items-start gap-6 lg:grid-cols-12">
        <section className="photo-col min-w-0 lg:col-span-7">
          <Card className="animate-enter stagger-1">
            <SectionHeading
              number="01"
              title="Photograph"
              description={
                <span className="font-data text-[10px] tracking-[0.04em] uppercase">
                  JPG · PNG · WEBP / {IMAGE_MAX_UPLOAD_MB} MB / {IMAGE_MIN_RAW_EDGE_PX} px min long edge
                </span>
              }
              action={
                meta ? (
                  <Badge variant="outline" className="rounded-md bg-card px-2.5 py-1 font-data text-[10px] tabular-nums">
                    {meta.width} × {meta.height}
                  </Badge>
                ) : null
              }
            />
            <CardContent>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => void acceptFile(event.target.files?.[0] ?? null)}
                data-testid="contribute-file"
              />

              {previewUrl ? (
                <figure className="photo-matte overflow-hidden rounded-xl border border-border bg-card">
                  <AspectRatio ratio={16 / 10} className="relative grid place-items-center bg-muted/40">
                    <img
                      src={previewUrl}
                      alt="Selected contribution preview"
                      className="absolute inset-0 h-full w-full object-contain"
                    />
                  </AspectRatio>
                  <figcaption className="photo-matte-foot flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
                    <span className="photo-matte-name truncate font-data text-[10px] text-muted-foreground">
                      {file?.name ?? "photograph"}
                    </span>
                    <span className="photo-matte-actions flex items-center gap-1">
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() => fileInputRef.current?.click()}
                      >
                        <RefreshCw className="size-3.5" aria-hidden="true" />
                        Replace
                      </Button>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        className="text-muted-foreground hover:text-destructive"
                        onClick={() => void acceptFile(null)}
                      >
                        <Trash2 className="size-3.5" aria-hidden="true" />
                        Remove
                      </Button>
                    </span>
                  </figcaption>
                </figure>
              ) : (
                <button
                  type="button"
                  className={cn(
                    "photo-drop group/drop flex min-h-[420px] w-full flex-col items-center justify-center gap-3 rounded-xl border border-dashed border-input bg-transparent px-6 py-14 text-center transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
                    dragging && "border-primary bg-primary/[0.03]",
                  )}
                  onClick={() => fileInputRef.current?.click()}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragging(true);
                  }}
                  onDragLeave={() => setDragging(false)}
                  onDrop={(event) => {
                    event.preventDefault();
                    setDragging(false);
                    void acceptFile(event.dataTransfer.files?.[0] ?? null);
                  }}
                >
                  <span className="grid size-12 place-items-center rounded-2xl bg-muted text-muted-foreground transition-colors group-hover/drop:bg-primary/10 group-hover/drop:text-primary">
                    <ImagePlus className="size-5" aria-hidden="true" />
                  </span>
                  <strong className="font-display text-2xl font-normal tracking-[-0.02em]">
                    Drop a photograph, or browse
                  </strong>
                  <span className="font-data text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                    One photo at a time · {IMAGE_MAX_UPLOAD_MB} MB maximum
                  </span>
                </button>
              )}

              {fieldError("file") ? <FieldError className="mt-2">{fieldError("file")}</FieldError> : null}
              {metaError ? (
                <Alert variant="destructive" className="mt-3 border-destructive/30 bg-destructive/5">
                  <CircleAlert aria-hidden="true" />
                  <AlertDescription>{metaError}</AlertDescription>
                </Alert>
              ) : null}
              {metaLoading ? (
                <div className="mt-3 flex items-center gap-2 text-xs text-muted-foreground">
                  <Spinner className="size-3.5" />
                  Reading photo metadata…
                </div>
              ) : null}

              {meta && meta.longEdge < IMAGE_WARN_RAW_EDGE_PX && meta.longEdge >= IMAGE_MIN_RAW_EDGE_PX ? (
                <Alert className="mt-4 border-gold/35 bg-gold-soft/60 text-gold-foreground">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle className="font-data text-[10px] tracking-[0.08em] uppercase">
                    Soft flag / low_recommended_res
                  </AlertTitle>
                  <AlertDescription className="text-gold-foreground/80">
                    Under the recommended {IMAGE_WARN_RAW_EDGE_PX} px long edge. Accepted; the reviewer will see the
                    flag.
                  </AlertDescription>
                </Alert>
              ) : null}

              <div className="mt-6 border-t border-border pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="flex items-center gap-2 font-data text-[10px] font-medium tracking-[0.14em] uppercase">
                    <Camera className="size-3.5 text-muted-foreground" aria-hidden="true" />
                    EXIF record
                  </h3>
                  <span className="font-data text-[9px] tracking-[0.05em] text-muted-foreground uppercase">
                    Client preview / server re-validates
                  </span>
                </div>
                {exif?.dateTaken || exif?.gps ? (
                  <dl className="mt-2 divide-y divide-border border-y border-border">
                    <ExifRow label="Date taken" value={exif.dateTaken ?? "Not present"} />
                    <ExifRow
                      label="Camera GPS"
                      value={exif.gps ? `${exif.gps.lat.toFixed(5)}, ${exif.gps.lng.toFixed(5)}` : "Not present"}
                    />
                    {exif.make || exif.model ? (
                      <ExifRow
                        label="Camera"
                        mono={false}
                        value={[exif.make, exif.model].filter(Boolean).join(" ")}
                      />
                    ) : null}
                  </dl>
                ) : (
                  <div className="mt-2 flex items-start gap-2.5 rounded-lg border border-dashed border-border p-3 text-xs leading-relaxed text-muted-foreground">
                    <Info className="mt-0.5 size-3.5 shrink-0" aria-hidden="true" />
                    No EXIF GPS or date found. Fine for family archives and internet finds; originals without EXIF get
                    a soft reviewer flag.
                  </div>
                )}
                {exif?.gps ? (
                  <Button type="button" className="mt-3" variant="outline" size="sm" onClick={jumpToExif}>
                    <Crosshair className="size-3.5" aria-hidden="true" />
                    Jump to EXIF GPS
                  </Button>
                ) : null}
              </div>

              <div className="mt-6 border-t border-border pt-4">
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <h3 className="font-data text-[10px] font-medium tracking-[0.14em] uppercase">Field notes</h3>
                  <span className="font-data text-[9px] tracking-[0.05em] text-muted-foreground uppercase">
                    Two-eyes review
                  </span>
                </div>
                <dl className="mt-1 divide-y divide-border">
                  {[
                    {
                      term: "Pin",
                      detail:
                        "The exact spot the camera stood, not the subject. Drag after the first click to fine-tune.",
                    },
                    {
                      term: "Year",
                      detail: "When the photograph was taken, not the event or building it depicts.",
                    },
                    {
                      term: "Proof",
                      detail:
                        "One landmark match, archive caption, or visible date stamp is enough for a reviewer to verify.",
                    },
                  ].map((note) => (
                    <div key={note.term} className="grid grid-cols-[64px_minmax(0,1fr)] gap-4 py-2.5">
                      <dt className="font-data text-[9px] tracking-[0.09em] text-muted-foreground uppercase">
                        {note.term}
                      </dt>
                      <dd className="text-xs leading-relaxed text-muted-foreground">{note.detail}</dd>
                    </div>
                  ))}
                </dl>
              </div>
            </CardContent>
          </Card>
        </section>

        <div className="form-col flex min-w-0 flex-col gap-6 lg:col-span-5">
          <Card className="animate-enter stagger-2">
            <SectionHeading
              number="02"
              title="Camera position"
              description="Click the exact spot where the camera stood, then drag to fine-tune."
              action={
                <Badge
                  variant="outline"
                  className="max-w-[12rem] truncate rounded-md bg-card px-2.5 py-1 font-data text-[10px] tabular-nums"
                >
                  {pin ? `${pin.lat.toFixed(5)}, ${pin.lng.toFixed(5)}` : "No pin"}
                </Badge>
              }
            />
            <CardContent>
              <PinPickerMap
                pin={pin}
                exifPin={exif?.gps ?? null}
                focus={focus}
                onChange={(next) => {
                  setPin(next);
                  setErrors((prev) => {
                    const copy = { ...prev };
                    delete copy.pin;
                    return copy;
                  });
                }}
                className="h-[300px] w-full"
                testId="contribute-map"
              />
              {fieldError("pin") ? (
                <FieldError className="mt-2">{fieldError("pin")}</FieldError>
              ) : (
                <p className="mt-2 flex items-center gap-1.5 text-xs text-muted-foreground">
                  <Info className="size-3.5" aria-hidden="true" />
                  {pin
                    ? "Pin set. Drag the marker to fine-tune the camera position."
                    : "A pin is required before the photo can be submitted."}
                </p>
              )}
            </CardContent>
          </Card>

          <Card className="animate-enter stagger-3">
            <SectionHeading
              number="03"
              title="Verification record"
              description="Hard errors block the upload. Every accepted photo goes to the two-eyes workbench."
            />
            <CardContent>
              {banner ? (
                <Alert variant="destructive" className="mb-5 border-destructive/30 bg-destructive/5">
                  <CircleAlert aria-hidden="true" />
                  <AlertTitle>Upload blocked</AlertTitle>
                  <AlertDescription>{banner}</AlertDescription>
                </Alert>
              ) : null}

              <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Field className="sm:col-span-2" data-invalid={Boolean(fieldError("author"))}>
                  <FieldLabel htmlFor="contribute-author">Author handle</FieldLabel>
                  <Input
                    id="contribute-author"
                    value={values.author}
                    maxLength={40}
                    placeholder="e.g. Redha"
                    aria-invalid={Boolean(fieldError("author"))}
                    onChange={(event) => setField("author", event.target.value)}
                    data-testid="contribute-author"
                  />
                  {fieldError("author") ? (
                    <FieldError>{fieldError("author")}</FieldError>
                  ) : (
                    <FieldDescription>
                      Shown to reviewers so the second pair of eyes is not the same person.
                    </FieldDescription>
                  )}
                </Field>

                <Field data-invalid={Boolean(fieldError("true_year"))}>
                  <FieldLabel htmlFor="contribute-year">Exact year</FieldLabel>
                  <Input
                    id="contribute-year"
                    className="font-data"
                    inputMode="numeric"
                    placeholder="1962"
                    maxLength={4}
                    value={values.true_year}
                    aria-invalid={Boolean(fieldError("true_year"))}
                    onChange={(event) => setField("true_year", event.target.value.replace(/[^\d]/g, ""))}
                    data-testid="contribute-year"
                  />
                  {fieldError("true_year") ? (
                    <FieldError>{fieldError("true_year")}</FieldError>
                  ) : (
                    <FieldDescription>No ranges, no “circa”.</FieldDescription>
                  )}
                </Field>

                <Field data-invalid={Boolean(fieldError("wilaya"))}>
                  <FieldLabel htmlFor="contribute-wilaya">Wilaya</FieldLabel>
                  {/* Native select is deliberate: Playwright drives this field with selectOption(). */}
                  <div className="relative">
                    <select
                      id="contribute-wilaya"
                      data-testid="contribute-wilaya"
                      className={cn(
                        "h-10 w-full appearance-none rounded-lg border border-input bg-card px-3 pr-9 text-sm transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 aria-invalid:border-destructive",
                        !values.wilaya && "text-muted-foreground",
                      )}
                      value={values.wilaya}
                      aria-invalid={Boolean(fieldError("wilaya"))}
                      onChange={(event) => setField("wilaya", event.target.value)}
                    >
                      <option value="">Select wilaya…</option>
                      {WILAYAS.map((wilaya) => (
                        <option key={wilaya.code} value={wilaya.code}>
                          {String(wilaya.code).padStart(2, "0")} · {wilaya.name}
                        </option>
                      ))}
                    </select>
                    <ChevronDown
                      className="pointer-events-none absolute top-1/2 right-3 size-4 -translate-y-1/2 text-muted-foreground"
                      aria-hidden="true"
                    />
                  </div>
                  {fieldError("wilaya") ? (
                    <FieldError>{fieldError("wilaya")}</FieldError>
                  ) : region ? (
                    <FieldDescription>Region: {REGION_LABELS[region]}</FieldDescription>
                  ) : null}
                </Field>

                <Field className="sm:col-span-2" data-invalid={Boolean(fieldError("place_name"))}>
                  <FieldLabel htmlFor="contribute-place">Place name</FieldLabel>
                  <Input
                    id="contribute-place"
                    value={values.place_name}
                    maxLength={100}
                    placeholder="e.g. Place d'Armes, Oran"
                    aria-invalid={Boolean(fieldError("place_name"))}
                    onChange={(event) => setField("place_name", event.target.value)}
                    data-testid="contribute-place"
                  />
                  {fieldError("place_name") ? (
                    <FieldError>{fieldError("place_name")}</FieldError>
                  ) : (
                    <FieldDescription>Shown on Reveal and the venue Stage.</FieldDescription>
                  )}
                </Field>

                <Field>
                  <FieldLabel htmlFor="contribute-source-type">Source type</FieldLabel>
                  <Select
                    value={values.source_type}
                    onValueChange={(value) => setField("source_type", value as SourceType)}
                  >
                    <SelectTrigger id="contribute-source-type" className="h-10 w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="original_photo">Original photo</SelectItem>
                      <SelectItem value="family_archive">Family / archive</SelectItem>
                      <SelectItem value="internet_hard">Hard internet find</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                <Field>
                  <FieldLabel htmlFor="contribute-difficulty">Difficulty</FieldLabel>
                  <Select
                    value={values.difficulty}
                    onValueChange={(value) => setField("difficulty", value as Difficulty)}
                  >
                    <SelectTrigger id="contribute-difficulty" className="h-10 w-full bg-card">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="easy">Easy</SelectItem>
                      <SelectItem value="medium">Medium</SelectItem>
                      <SelectItem value="hard">Hard</SelectItem>
                    </SelectContent>
                  </Select>
                </Field>

                {values.source_type === "internet_hard" ? (
                  <Field className="sm:col-span-2" data-invalid={Boolean(fieldError("source_url"))}>
                    <FieldLabel htmlFor="contribute-source-url">Source URL</FieldLabel>
                    <Input
                      id="contribute-source-url"
                      className="font-data"
                      type="url"
                      placeholder="https://…"
                      value={values.source_url}
                      aria-invalid={Boolean(fieldError("source_url"))}
                      onChange={(event) => setField("source_url", event.target.value)}
                      data-testid="contribute-source-url"
                    />
                    {fieldError("source_url") ? <FieldError>{fieldError("source_url")}</FieldError> : null}
                  </Field>
                ) : values.source_type === "family_archive" ? (
                  <Field className="sm:col-span-2">
                    <FieldLabel htmlFor="contribute-source-url">Source URL (optional)</FieldLabel>
                    <Input
                      id="contribute-source-url"
                      className="font-data"
                      type="url"
                      placeholder="https://…"
                      value={values.source_url}
                      onChange={(event) => setField("source_url", event.target.value)}
                    />
                  </Field>
                ) : null}

                <Field className="sm:col-span-2" data-invalid={Boolean(fieldError("evidence_notes"))}>
                  <FieldLabel htmlFor="contribute-evidence">Evidence notes</FieldLabel>
                  <Textarea
                    id="contribute-evidence"
                    rows={5}
                    value={values.evidence_notes}
                    placeholder="How do you prove the exact camera spot and year? Landmarks, archive captions, dates…"
                    aria-invalid={Boolean(fieldError("evidence_notes"))}
                    onChange={(event) => setField("evidence_notes", event.target.value)}
                    data-testid="contribute-evidence"
                  />
                  {fieldError("evidence_notes") ? (
                    <FieldError>{fieldError("evidence_notes")}</FieldError>
                  ) : (
                    <FieldDescription
                      className={cn(
                        "font-data text-[10px] tabular-nums",
                        evidenceLength < EVIDENCE_MIN_CHARS && "text-warning",
                      )}
                    >
                      {evidenceLength} / {EVIDENCE_MIN_CHARS} characters minimum
                    </FieldDescription>
                  )}
                </Field>
              </FieldGroup>

              <Field
                orientation="horizontal"
                data-invalid={Boolean(fieldError("rights_confirmed"))}
                className="mt-6 items-start rounded-xl border border-border bg-muted/25 p-4"
              >
                <Checkbox
                  id="contribute-rights"
                  data-testid="contribute-rights"
                  checked={values.rights_confirmed}
                  aria-invalid={Boolean(fieldError("rights_confirmed"))}
                  onCheckedChange={(checked) => setField("rights_confirmed", checked === true)}
                  className="mt-0.5"
                />
                <FieldContent>
                  <FieldLabel htmlFor="contribute-rights" className="text-[13px] leading-relaxed font-normal">
                    I confirm this photo has no private faces, car plates, or sensitive military sites, and I verified
                    its exact place and year.
                  </FieldLabel>
                  {fieldError("rights_confirmed") ? (
                    <FieldError>{fieldError("rights_confirmed")}</FieldError>
                  ) : null}
                </FieldContent>
              </Field>

              <Separator className="my-5" />

              <p className="mb-3 font-data text-[10px] leading-relaxed tracking-[0.04em] text-muted-foreground uppercase">
                Accepted uploads become PENDING_REVIEW until a second organizer verifies them.
              </p>
              <Button
                type="submit"
                size="lg"
                className="h-11 w-full shadow-brand"
                disabled={submitting}
                data-testid="contribute-submit"
              >
                {submitting ? (
                  <>
                    <Spinner className="size-4" />
                    Uploading…
                  </>
                ) : (
                  <>
                    <Upload className="size-4" aria-hidden="true" />
                    Submit for review
                  </>
                )}
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    </form>
  );
}

export function AcceptedCard({ image, onDismiss }: { image: UploadedImage; onDismiss: () => void }) {
  return (
    <Card className="accepted-strip mt-6 animate-enter border-primary/30 bg-primary/[0.035]">
      <CardContent className="flex flex-col gap-3 pt-1 sm:flex-row sm:items-start">
        <span className="mt-0.5 grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <CheckCircle2 className="size-4" aria-hidden="true" />
        </span>
        <div className="accepted-body min-w-0 flex-1">
          <strong className="font-data text-[10px] font-medium tracking-[0.09em] uppercase">
            Accepted · PENDING_REVIEW
          </strong>
          <p className="mt-0.5 text-xs text-muted-foreground">
            {image.width} × {image.height} · queued for a second organizer.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {image.auto_flags.length > 0 ? (
              image.auto_flags.map((flag: AutoFlag) => (
                <Badge
                  key={`${flag.code}-${flag.image_id ?? ""}`}
                  variant="outline"
                  className="gap-1 rounded-md bg-card px-2 py-0.5 font-data text-[9px] tracking-[0.03em] text-muted-foreground"
                >
                  <Flag className="size-2.5 text-gold" aria-hidden="true" />
                  {flagText(flag)}
                </Badge>
              ))
            ) : (
              <span className="accepted-flags font-data text-[9px] tracking-[0.05em] text-muted-foreground uppercase">
                No automatic flags
              </span>
            )}
          </div>
        </div>
        <Tooltip>
          <TooltipTrigger asChild>
            <Button type="button" variant="ghost" size="sm" className="self-start" onClick={onDismiss}>
              Dismiss
            </Button>
          </TooltipTrigger>
          <TooltipContent>Hide this notice</TooltipContent>
        </Tooltip>
      </CardContent>
    </Card>
  );
}
