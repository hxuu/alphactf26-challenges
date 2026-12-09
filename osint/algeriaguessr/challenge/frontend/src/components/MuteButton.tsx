import { Volume2, VolumeX } from "lucide-react";
import { useMuted, toggleMuted } from "./hooks";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export function MuteButton({ compact = false }: { compact?: boolean }) {
  const muted = useMuted();
  return (
    <Button
      type="button"
      variant="ghost"
      size={compact ? "icon-sm" : "sm"}
      onClick={() => toggleMuted()}
      aria-pressed={muted}
      aria-label={muted ? "Unmute (S)" : "Mute (S)"}
      title={`${muted ? "Unmute" : "Mute"} (S)`}
      className={cn("gap-2 text-muted-foreground hover:text-foreground", muted && "text-foreground")}
    >
      {muted ? <VolumeX className="size-4" aria-hidden="true" /> : <Volume2 className="size-4" aria-hidden="true" />}
      {compact ? null : <span>{muted ? "Muted" : "Sound on"}</span>}
    </Button>
  );
}
