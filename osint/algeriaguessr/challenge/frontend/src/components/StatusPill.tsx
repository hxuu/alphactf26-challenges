import { Flag } from "lucide-react";
import type { SessionState } from "../contracts/protocol";
import { Badge } from "@/components/ui/badge";
import { cn } from "@/lib/utils";

const SESSION_LABELS: Record<SessionState, string> = {
  DRAFT: "Draft",
  LOBBY: "Lobby open",
  COUNTDOWN: "Starting",
  ROUND_ACTIVE: "Live",
  PAUSED: "Paused",
  ROUND_REVEAL: "Reveal",
  SESSION_COMPLETE: "Completed",
  VOIDED: "Voided",
};

const SESSION_TONE: Record<SessionState, string> = {
  DRAFT: "border-border bg-secondary text-secondary-foreground",
  LOBBY: "border-primary/25 bg-primary/10 text-primary",
  COUNTDOWN: "border-gold/30 bg-gold/15 text-gold-foreground",
  ROUND_ACTIVE: "border-primary bg-primary text-primary-foreground",
  PAUSED: "border-warning/30 bg-warning/10 text-warning",
  ROUND_REVEAL: "border-gold/35 bg-gold/15 text-gold-foreground",
  SESSION_COMPLETE: "border-border bg-card text-foreground",
  VOIDED: "border-destructive/25 bg-destructive/10 text-destructive",
};

export function SessionStatusPill({ state }: { state: SessionState }) {
  return (
    <Badge
      variant="outline"
      className={cn("pill rounded-md px-2.5 py-1 font-data text-[10px] tracking-[0.06em] uppercase", SESSION_TONE[state])}
    >
      {SESSION_LABELS[state] ?? state}
    </Badge>
  );
}

export type ImageStatus = "PENDING_REVIEW" | "READY" | "REJECTED" | "RETIRED";

const IMAGE_LABELS: Record<ImageStatus, string> = {
  PENDING_REVIEW: "Pending review",
  READY: "Ready",
  REJECTED: "Rejected",
  RETIRED: "Retired",
};

const IMAGE_TONE: Record<ImageStatus, string> = {
  PENDING_REVIEW: "pill-warn border-warning/30 bg-warning/10 text-warning",
  READY: "pill-primary border-primary/25 bg-primary/10 text-primary",
  REJECTED: "pill-danger border-destructive/25 bg-destructive/10 text-destructive",
  RETIRED: "border-border bg-secondary text-muted-foreground",
};

export function ImageStatusPill({ status }: { status: string }) {
  const key = status as ImageStatus;
  return (
    <Badge
      variant="outline"
      className={cn(
        "pill rounded-md px-2.5 py-1 font-data text-[10px] tracking-[0.04em] uppercase",
        IMAGE_TONE[key] ?? "border-border bg-secondary text-muted-foreground",
      )}
    >
      {IMAGE_LABELS[key] ?? status}
    </Badge>
  );
}

export function FlagBadge({ code, detail }: { code: string; detail?: string }) {
  const label = code.replace(/_/g, " ");
  return (
    <Badge
      variant="outline"
      className="flag-badge gap-1.5 rounded-md border-border bg-card font-data text-[10px] tracking-[0.03em] text-muted-foreground"
      title={detail ?? label}
    >
      <Flag className="size-3 text-gold" aria-hidden="true" />
      {label}
    </Badge>
  );
}
