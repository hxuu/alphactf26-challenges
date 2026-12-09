import { cn } from "@/lib/utils";
import { connectionLabel, type ConnStatus } from "../net/ws";

const TONE: Record<ConnStatus, string> = {
  open: "bg-primary",
  connecting: "bg-gold",
  reconnecting: "bg-gold",
  offline: "bg-destructive",
  closed: "bg-muted-foreground",
};

export function ConnectionBadge({ status }: { status: ConnStatus }) {
  const label = connectionLabel(status);
  return (
    <span
      className="inline-flex items-center gap-1.5 font-data text-[10px] uppercase tracking-[0.1em] text-muted-foreground"
      title={`Realtime connection: ${label}`}
    >
      <span
        className={cn(
          "size-1.5 rounded-full",
          TONE[status],
          status === "open" && "animate-ring-pulse",
        )}
        aria-hidden="true"
      />
      <span>{label}</span>
    </span>
  );
}
