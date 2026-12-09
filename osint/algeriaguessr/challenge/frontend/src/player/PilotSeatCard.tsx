import { Eye, Hand, Hourglass, RadioTower, UserRound } from "lucide-react";
import type { SeatInfo } from "../contracts/protocol";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

interface PilotSeatCardProps {
  isPilot: boolean;
  seat: SeatInfo | null;
  now: number;
  sessionActive: boolean;
  busy?: boolean;
  onHandOff: () => void;
  onTakeOver: () => void;
}

export function PilotSeatCard({
  isPilot,
  seat,
  now,
  sessionActive,
  busy = false,
  onHandOff,
  onTakeOver,
}: PilotSeatCardProps) {
  const holdRemainingMs = seat?.hold_until ? Math.max(0, seat.hold_until - now) : 0;
  const holdRemainingS = Math.ceil(holdRemainingMs / 1000);
  const vacant = seat?.status === "vacant";
  const holdActive = vacant && holdRemainingS > 0;
  const canTakeOver = !isPilot && vacant && !holdActive;

  let tone = "watching";
  let title = "Watching your pilot";
  let state = "Read-only";
  let Icon = Eye;

  if (isPilot) {
    tone = "pilot";
    title = "You are the pilot";
    state = "Live control";
    Icon = Hand;
  } else if (holdActive) {
    tone = "holding";
    title = `Pilot seat held for ${holdRemainingS}s`;
    state = "Reconnecting";
    Icon = Hourglass;
  } else if (vacant) {
    tone = "vacant";
    title = "Pilot seat is open";
    state = "Available";
    Icon = UserRound;
  } else if (!seat) {
    tone = "watching";
    title = "No pilot seat yet";
    state = "Standby";
    Icon = RadioTower;
  }

  const iconTone: Record<string, string> = {
    pilot: "text-primary",
    vacant: "text-gold-foreground",
    holding: "text-warning",
    watching: "text-muted-foreground",
  };

  return (
    <div
      className={cn(
        "pilot-seat flex flex-wrap items-center gap-x-3 gap-y-2 border-y py-3",
        tone === "pilot" && "border-primary/25",
        tone === "vacant" && "border-gold/40",
        tone === "holding" && "border-warning/35",
        tone === "watching" && "border-border/80",
      )}
    >
      <Icon className={cn("size-4 shrink-0", iconTone[tone])} aria-hidden="true" />

      <div className="pilot-seat-copy flex min-w-0 items-baseline gap-2">
        <strong className="truncate text-[13px] font-medium leading-snug">{title}</strong>
        <span className="font-data text-[9px] tracking-[0.08em] text-muted-foreground uppercase">{state}</span>
      </div>

      <div className="pilot-seat-action ml-auto shrink-0">
        {isPilot ? (
          <Button variant="outline" size="xs" className="gap-1.5" onClick={onHandOff} disabled={busy || !sessionActive}>
            <Hand className="size-3" aria-hidden="true" />
            Hand Off
          </Button>
        ) : canTakeOver ? (
          <Button size="xs" className="gap-1.5" onClick={onTakeOver} disabled={busy}>
            <UserRound className="size-3" aria-hidden="true" />
            Take Pilot
          </Button>
        ) : holdActive ? (
          <span className="pilot-seat-held inline-flex items-center gap-1.5 font-data text-[10px] tabular-nums text-warning">
            <Hourglass className="size-3" aria-hidden="true" />
            {holdRemainingS}s
          </span>
        ) : (
          <span className="pilot-seat-watching inline-flex items-center gap-1.5 font-data text-[10px] text-muted-foreground">
            <Eye className="size-3" aria-hidden="true" />
            Read-only
          </span>
        )}
      </div>
    </div>
  );
}
