import { useEffect, useState } from "react";
import { Modal } from "./Modal";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

interface ReasonDialogProps {
  open: boolean;
  title: string;
  description?: string;
  confirmLabel: string;
  tone?: "primary" | "danger" | "warn";
  /** Mandatory note (reject, retire, admin mutations). */
  requireReason?: boolean;
  reasonLabel?: string;
  placeholder?: string;
  busy?: boolean;
  error?: string | null;
  onCancel: () => void;
  onConfirm: (reason: string) => void;
}

/**
 * One dialog for every admin mutation: the HTTP contract requires a non-empty
 * `reason` on mutating calls, and reject needs a visible author-facing note.
 */
export function ReasonDialog({
  open,
  title,
  description,
  confirmLabel,
  tone = "primary",
  requireReason = true,
  reasonLabel = "Reason",
  placeholder = "Explain what changed and why (recorded in the audit log)",
  busy = false,
  error,
  onCancel,
  onConfirm,
}: ReasonDialogProps) {
  const [reason, setReason] = useState("");

  useEffect(() => {
    if (open) setReason("");
  }, [open]);

  const trimmed = reason.trim();
  const disabled = busy || (requireReason && trimmed.length === 0);

  return (
    <Modal
      open={open}
      title={title}
      subtitle={description}
      onClose={busy ? () => undefined : onCancel}
      size="sm"
      footer={
        <>
          <Button variant="ghost" onClick={onCancel} disabled={busy}>
            Cancel
          </Button>
          <Button
            variant={tone === "danger" ? "destructive" : "default"}
            className={tone === "warn" ? "bg-warning text-white hover:bg-warning/90" : undefined}
            onClick={() => onConfirm(trimmed)}
            disabled={disabled}
          >
            {busy ? "Working…" : confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-4">
        {error ? (
          <Alert variant="destructive" className="error-note">
            <AlertDescription>{error}</AlertDescription>
          </Alert>
        ) : null}
        <div className="space-y-2">
          <Label htmlFor="reason-dialog-note" className="font-data text-[10px] uppercase tracking-[0.12em] text-muted-foreground">
            {reasonLabel}
            {requireReason ? <span className="ml-1 text-destructive">*</span> : null}
          </Label>
          <Textarea
            id="reason-dialog-note"
            rows={4}
            value={reason}
            placeholder={placeholder}
            onChange={(event) => setReason(event.target.value)}
            disabled={busy}
            autoFocus
            className="min-h-28 resize-y"
          />
        </div>
        {requireReason ? (
          <p className="field-hint text-xs text-muted-foreground">
            {trimmed.length} characters · required for the audit log.
          </p>
        ) : null}
      </div>
    </Modal>
  );
}
