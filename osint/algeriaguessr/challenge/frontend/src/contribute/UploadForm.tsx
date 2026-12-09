import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import {
  Camera,
  CheckCircle2,
  ChevronDown,
  CircleAlert,
  Crosshair,
  ImagePlus,
  RefreshCw,
  Trash2,
  TriangleAlert,
  Upload,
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
  type SourceType,
  type UploadResponse,
  type UploadedImage,
} from "./types";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import { AspectRatio } from "@/components/ui/aspect-ratio";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Field, FieldContent, FieldDescription, FieldError, FieldGroup, FieldLabel } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Spinner } from "@/components/ui/spinner";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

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
  author: string;
  onAuthorChange: (author: string) => void;
  onUploaded: (image: UploadedImage) => void;
}

interface FormValues {
  true_year: string;
  wilaya: string;
  place_name: string;
  source_type: SourceType;
  source_url: string;
  evidence_notes: string;
  rights_confirmed: boolean;
}

function initialValues(): FormValues {
  return {
    true_year: "",
    wilaya: "",
    place_name: "",
    source_type: "original_photo",
    source_url: "",
    evidence_notes: "",
    rights_confirmed: false,
  };
}

function validate(
  values: FormValues,
  author: string,
  file: File | null,
  meta: ImageMeta | null,
  pin: { lat: number; lng: number } | null,
) {
  const errors: Record<string, string> = {};
  const name = author.trim();
  if (name.length < 2 || name.length > 40) errors.author = "Name must be 2–40 characters.";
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
    errors.evidence_notes = `Evidence needs at least ${EVIDENCE_MIN_CHARS} characters.`;
  }
  if (!pin) errors.pin = "Click the exact camera position on the map.";
  else if (pin.lat < 18 || pin.lat > 38.5 || pin.lng < -9.5 || pin.lng > 12.5) {
    errors.pin = "The pin must be inside Algeria.";
  }
  if (!values.rights_confirmed) errors.rights_confirmed = "Confirm the rights & safety checklist.";
  return errors;
}

function PanelHeading({ title, action }: { title: string; action?: ReactNode }) {
  return (
    <CardHeader className="border-b border-border/70 pb-3">
      <div className="flex items-center justify-between gap-3">
        <CardTitle className="font-display text-2xl leading-none font-normal tracking-[-0.02em]">{title}</CardTitle>
        {action}
      </div>
    </CardHeader>
  );
}

export function UploadForm({ author, onAuthorChange, onUploaded }: UploadFormProps) {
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

  const setAuthor = useCallback(
    (value: string) => {
      onAuthorChange(value);
      setErrors((prev) => {
        if (!prev.author) return prev;
        const next = { ...prev };
        delete next.author;
        return next;
      });
      setServerFields((prev) => {
        if (!prev.author) return prev;
        const next = { ...prev };
        delete next.author;
        return next;
      });
    },
    [onAuthorChange],
  );

  const acceptFile = useCallback(async (next: File | null) => {
    const seq = ++metaSeqRef.current;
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
    const clientErrors = validate(values, author, file, meta, pin);
    setErrors(clientErrors);
    setServerFields({});
    setBanner(null);
    if (Object.keys(clientErrors).length > 0) return;
    if (!file || !pin) return;

    const form = new FormData();
    form.set("file", file);
    form.set("author", author.trim());
    form.set("true_lat", pin.lat.toFixed(6));
    form.set("true_lng", pin.lng.toFixed(6));
    form.set("true_year", values.true_year.trim());
    form.set("wilaya", values.wilaya);
    form.set("place_name", values.place_name.trim());
    form.set("source_type", values.source_type);
    if (values.source_url.trim()) form.set("source_url", values.source_url.trim());
    form.set("evidence_notes", values.evidence_notes.trim());
    form.set("difficulty", "medium");
    form.set("rights_confirmed", values.rights_confirmed ? "true" : "false");

    setSubmitting(true);
    try {
      const response = await apiForm<UploadResponse>("/api/contribute/images", form);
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
        wilaya: prev.wilaya,
        source_type: "original_photo",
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
  const hasExif = Boolean(exif?.dateTaken || exif?.gps || exif?.make || exif?.model);

  return (
    <form className="contribute-form mt-7" onSubmit={submit} noValidate>
      <div className="grid grid-cols-1 gap-6 lg:grid-cols-12">
        <section className="min-w-0 lg:col-span-7">
          <Card className="flex h-full flex-col shadow-none">
            <PanelHeading
              title="Photo"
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
                <figure className="overflow-hidden rounded-lg border border-border bg-card">
                  <AspectRatio ratio={16 / 10} className="relative grid place-items-center bg-muted/40">
                    <img
                      src={previewUrl}
                      alt="Selected contribution preview"
                      className="absolute inset-0 h-full w-full object-cover"
                    />
                  </AspectRatio>
                  <figcaption className="flex flex-wrap items-center justify-between gap-2 border-t border-border px-3 py-2">
                    <span className="truncate font-data text-[10px] text-muted-foreground">
                      {file?.name ?? "photograph"}
                    </span>
                    <span className="flex items-center gap-1">
                      <Button type="button" variant="ghost" size="sm" onClick={() => fileInputRef.current?.click()}>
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
                    "group/drop flex min-h-[420px] w-full flex-col items-center justify-center gap-3 rounded-lg border border-dashed border-input bg-transparent px-6 py-12 text-center transition-colors outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50",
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
                  <span className="grid size-11 place-items-center rounded-xl bg-muted text-muted-foreground transition-colors group-hover/drop:bg-primary/10 group-hover/drop:text-primary">
                    <ImagePlus className="size-5" aria-hidden="true" />
                  </span>
                  <strong className="font-display text-2xl font-normal tracking-[-0.02em]">
                    Drop a photo, or browse
                  </strong>
                  <span className="font-data text-[10px] tracking-[0.1em] text-muted-foreground uppercase">
                    JPG · PNG · WebP / {IMAGE_MAX_UPLOAD_MB} MB max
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
                  Reading photo…
                </div>
              ) : null}

              {meta && meta.longEdge < IMAGE_WARN_RAW_EDGE_PX && meta.longEdge >= IMAGE_MIN_RAW_EDGE_PX ? (
                <Alert className="mt-3 border-gold/35 bg-gold-soft/60 text-gold-foreground">
                  <TriangleAlert aria-hidden="true" />
                  <AlertTitle className="font-data text-[10px] tracking-[0.08em] uppercase">
                    Low resolution
                  </AlertTitle>
                  <AlertDescription className="text-gold-foreground/80">
                    Under {IMAGE_WARN_RAW_EDGE_PX} px long edge. Accepted, with a reviewer flag.
                  </AlertDescription>
                </Alert>
              ) : null}

              {meta ? (
                <div className="mt-4 flex flex-wrap items-center gap-x-3 gap-y-2 border-t border-border/70 pt-3">
                  <span className="inline-flex items-center gap-1.5 font-data text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
                    <Camera className="size-3.5" aria-hidden="true" />
                    Camera
                  </span>
                  {hasExif ? (
                    <>
                      {exif?.dateTaken ? (
                        <span className="font-data text-[10px] text-foreground/70">{exif.dateTaken}</span>
                      ) : null}
                      {exif?.make || exif?.model ? (
                        <span className="text-[11px] text-foreground/70">
                          {[exif?.make, exif?.model].filter(Boolean).join(" ")}
                        </span>
                      ) : null}
                      {exif?.gps ? (
                        <span className="font-data text-[10px] text-foreground/70 tabular-nums">
                          {exif.gps.lat.toFixed(4)}, {exif.gps.lng.toFixed(4)}
                        </span>
                      ) : null}
                      {exif?.gps ? (
                        <Button type="button" variant="ghost" size="xs" className="gap-1" onClick={jumpToExif}>
                          <Crosshair className="size-3" aria-hidden="true" />
                          Use GPS pin
                        </Button>
                      ) : null}
                    </>
                  ) : (
                    <span className="font-data text-[10px] text-muted-foreground">No EXIF</span>
                  )}
                </div>
              ) : null}
            </CardContent>
          </Card>
        </section>

        <section className="min-w-0 lg:col-span-5">
          <Card className="flex h-full flex-col shadow-none">
            <PanelHeading
              title="Camera"
              action={
                <Badge
                  variant="outline"
                  className="max-w-[12rem] truncate rounded-md bg-card px-2.5 py-1 font-data text-[10px] tabular-nums"
                >
                  {pin ? `${pin.lat.toFixed(4)}, ${pin.lng.toFixed(4)}` : "No pin"}
                </Badge>
              }
            />
            <CardContent className="flex flex-1 flex-col">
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
                className="min-h-[380px] w-full flex-1 [&_.map-hint]:hidden!"
                testId="contribute-map"
              />
              {fieldError("pin") ? (
                <FieldError className="mt-2">{fieldError("pin")}</FieldError>
              ) : (
                <p className="mt-2 min-h-[14px] font-data text-[9px] tracking-[0.08em] text-muted-foreground uppercase">
                  {pin ? null : "Click the camera position · drag to adjust"}
                </p>
              )}
            </CardContent>
          </Card>
        </section>
      </div>

      <Card className="mt-6 shadow-none">
        <PanelHeading title="Details" />
        <CardContent>
          {banner ? (
            <Alert variant="destructive" className="mb-5 border-destructive/30 bg-destructive/5">
              <CircleAlert aria-hidden="true" />
              <AlertTitle>Upload blocked</AlertTitle>
              <AlertDescription>{banner}</AlertDescription>
            </Alert>
          ) : null}

          <FieldGroup className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
            <Field data-invalid={Boolean(fieldError("author"))}>
              <FieldLabel htmlFor="contribute-author">Name</FieldLabel>
              <Input
                id="contribute-author"
                value={author}
                maxLength={40}
                placeholder="Your name"
                aria-invalid={Boolean(fieldError("author"))}
                onChange={(event) => setAuthor(event.target.value)}
                data-testid="contribute-author"
              />
              {fieldError("author") ? <FieldError>{fieldError("author")}</FieldError> : null}
            </Field>

            <Field data-invalid={Boolean(fieldError("true_year"))}>
              <FieldLabel htmlFor="contribute-year">Year</FieldLabel>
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
              {fieldError("true_year") ? <FieldError>{fieldError("true_year")}</FieldError> : null}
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
                  <option value="">Select wilaya</option>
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

            <Field>
              <FieldLabel htmlFor="contribute-source-type">Source</FieldLabel>
              <Select
                value={values.source_type}
                onValueChange={(value) => setField("source_type", value as SourceType)}
              >
                <SelectTrigger id="contribute-source-type" className="h-10 w-full bg-card">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="original_photo">Original photo</SelectItem>
                  <SelectItem value="family_archive">Family archive</SelectItem>
                  <SelectItem value="internet_hard">Internet find</SelectItem>
                </SelectContent>
              </Select>
            </Field>

            <Field className="sm:col-span-2" data-invalid={Boolean(fieldError("place_name"))}>
              <FieldLabel htmlFor="contribute-place">Place</FieldLabel>
              <Input
                id="contribute-place"
                value={values.place_name}
                maxLength={100}
                placeholder="e.g. Place d'Armes, Oran"
                aria-invalid={Boolean(fieldError("place_name"))}
                onChange={(event) => setField("place_name", event.target.value)}
                data-testid="contribute-place"
              />
              {fieldError("place_name") ? <FieldError>{fieldError("place_name")}</FieldError> : null}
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
                <FieldLabel htmlFor="contribute-source-url">Source URL</FieldLabel>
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

            <Field className="sm:col-span-2 xl:col-span-4" data-invalid={Boolean(fieldError("evidence_notes"))}>
              <FieldLabel htmlFor="contribute-evidence">Evidence</FieldLabel>
              <Textarea
                id="contribute-evidence"
                rows={4}
                value={values.evidence_notes}
                placeholder="Landmark match, archive caption, date stamp…"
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
                  {evidenceLength} / {EVIDENCE_MIN_CHARS} min
                </FieldDescription>
              )}
            </Field>
          </FieldGroup>

          <Field
            orientation="horizontal"
            data-invalid={Boolean(fieldError("rights_confirmed"))}
            className="mt-5 items-start rounded-lg border border-border bg-muted/25 p-4"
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
                I can share this photo — no private faces, plates, or sensitive sites.
              </FieldLabel>
              {fieldError("rights_confirmed") ? (
                <FieldError>{fieldError("rights_confirmed")}</FieldError>
              ) : null}
            </FieldContent>
          </Field>

          <Button
            type="submit"
            size="lg"
            className="mt-5 h-11 w-full"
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
    </form>
  );
}

export function AcceptedCard({ image, onDismiss }: { image: UploadedImage; onDismiss: () => void }) {
  return (
    <Card className="accepted-strip mt-6 animate-enter border-primary/30 bg-primary/[0.035] shadow-none">
      <CardContent className="flex flex-col gap-3 sm:flex-row sm:items-center">
        <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-primary/10 text-primary">
          <CheckCircle2 className="size-4" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <strong className="font-data text-[10px] font-medium tracking-[0.09em] uppercase">
            Accepted · PENDING_REVIEW
          </strong>
          <p className="mt-0.5 font-data text-[10px] text-muted-foreground tabular-nums">
            {image.width} × {image.height}
            {image.auto_flags.length > 0
              ? ` · ${image.auto_flags.map((flag) => flagText(flag)).join(" · ")}`
              : null}
          </p>
        </div>
        <Button type="button" variant="ghost" size="sm" className="self-start sm:self-center" onClick={onDismiss}>
          Dismiss
        </Button>
      </CardContent>
    </Card>
  );
}
