import { AlertTriangle, CheckCircle2, Info, OctagonAlert, X } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { cn } from "@/lib/utils";

export type ToastKind = "info" | "success" | "warning" | "error";

export interface ToastItem {
  id: number;
  kind: ToastKind;
  title: string;
  message?: string;
}

export interface ToastApi {
  toasts: ToastItem[];
  push: (kind: ToastKind, title: string, message?: string) => number;
  dismiss: (id: number) => void;
}

export function useToasts(): ToastApi {
  const [toasts, setToasts] = useState<ToastItem[]>([]);
  const idRef = useRef(0);
  const timersRef = useRef(new Map<number, ReturnType<typeof setTimeout>>());

  const dismiss = useCallback((id: number) => {
    setToasts((prev) => prev.filter((toast) => toast.id !== id));
    const timer = timersRef.current.get(id);
    if (timer) {
      clearTimeout(timer);
      timersRef.current.delete(id);
    }
  }, []);

  const push = useCallback(
    (kind: ToastKind, title: string, message?: string) => {
      const id = ++idRef.current;
      setToasts((prev) => [...prev.slice(-3), { id, kind, title, message }]);
      const timer = setTimeout(() => dismiss(id), kind === "error" ? 8000 : 4800);
      timersRef.current.set(id, timer);
      return id;
    },
    [dismiss],
  );

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const timer of timers.values()) clearTimeout(timer);
      timers.clear();
    };
  }, []);

  return { toasts, push, dismiss };
}

const ICONS = {
  success: CheckCircle2,
  error: OctagonAlert,
  warning: AlertTriangle,
  info: Info,
} satisfies Record<ToastKind, typeof Info>;

const TONE: Record<ToastKind, string> = {
  success: "border-primary/25 bg-card text-card-foreground [&_.toast-icon]:bg-primary/10 [&_.toast-icon]:text-primary",
  error:
    "border-destructive/30 bg-card text-card-foreground [&_.toast-icon]:bg-destructive/10 [&_.toast-icon]:text-destructive",
  warning: "border-warning/30 bg-card text-card-foreground [&_.toast-icon]:bg-warning/10 [&_.toast-icon]:text-warning",
  info: "border-border bg-card text-card-foreground [&_.toast-icon]:bg-secondary [&_.toast-icon]:text-muted-foreground",
};

export function ToastHost({ toasts, onDismiss }: { toasts: ToastItem[]; onDismiss: (id: number) => void }) {
  if (toasts.length === 0) return null;
  return (
    <div
      className="toast-host pointer-events-none fixed right-5 bottom-5 z-[100] flex w-[min(24rem,calc(100vw-2.5rem))] flex-col gap-2"
      role="region"
      aria-label="Notifications"
      aria-live="polite"
    >
      {toasts.map((toast) => {
        const Icon = ICONS[toast.kind];
        return (
          <div
            key={toast.id}
            className={cn(
              "toast pointer-events-auto flex animate-enter-fast items-start gap-3 rounded-xl border p-3.5 shadow-float ring-1 ring-foreground/5",
              `toast-${toast.kind}`,
              TONE[toast.kind],
            )}
            role={toast.kind === "error" ? "alert" : "status"}
          >
            <span className="toast-icon mt-0.5 grid size-8 shrink-0 place-items-center rounded-lg">
              <Icon className="size-4" aria-hidden="true" />
            </span>
            <div className="toast-body min-w-0 flex-1 pt-0.5">
              <strong className="block text-[13px] font-semibold leading-snug">{toast.title}</strong>
              {toast.message ? (
                <span className="mt-0.5 block text-xs leading-relaxed text-muted-foreground">{toast.message}</span>
              ) : null}
            </div>
            <Button
              variant="ghost"
              size="icon-xs"
              className="toast-close -mr-1 -mt-1 text-muted-foreground"
              onClick={() => onDismiss(toast.id)}
              aria-label="Dismiss notification"
            >
              <X className="size-3.5" />
            </Button>
          </div>
        );
      })}
    </div>
  );
}
