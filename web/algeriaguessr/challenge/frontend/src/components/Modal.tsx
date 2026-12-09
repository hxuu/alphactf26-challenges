import { X } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { cn } from "@/lib/utils";

interface ModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  onClose: () => void;
  children: ReactNode;
  footer?: ReactNode;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
  closeOnBackdrop?: boolean;
}

const SIZE: Record<NonNullable<ModalProps["size"]>, string> = {
  sm: "sm:max-w-lg",
  md: "sm:max-w-2xl",
  lg: "sm:max-w-4xl",
  xl: "sm:max-w-6xl",
};

export function Modal({
  open,
  title,
  subtitle,
  onClose,
  children,
  footer,
  size = "md",
  className,
  closeOnBackdrop = true,
}: ModalProps) {
  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) onClose();
      }}
    >
      <DialogContent
        showCloseButton={false}
        className={cn(
          "flex max-h-[min(88vh,56rem)] w-full flex-col gap-0 overflow-hidden p-0",
          SIZE[size],
          className,
        )}
        onInteractOutside={(event) => {
          if (!closeOnBackdrop) event.preventDefault();
        }}
      >
        <DialogHeader className="flex-row items-start justify-between gap-6 border-b bg-card px-6 py-5">
          <div className="min-w-0 space-y-1">
            <DialogTitle className="font-display text-2xl font-normal leading-tight tracking-tight">
              {title}
            </DialogTitle>
            <DialogDescription className={subtitle ? "text-sm text-muted-foreground" : "sr-only"}>
              {subtitle ?? title}
            </DialogDescription>
          </div>
          <DialogClose asChild>
            <Button variant="ghost" size="icon-sm" aria-label="Close dialog" className="-mr-2 -mt-1">
              <X className="size-4" />
            </Button>
          </DialogClose>
        </DialogHeader>
        <div className="modal-body min-h-0 flex-1 overflow-y-auto px-6 py-5">{children}</div>
        {footer ? (
          <div className="modal-foot flex flex-col-reverse gap-2 border-t bg-muted/35 px-6 py-4 sm:flex-row sm:justify-end">
            {footer}
          </div>
        ) : null}
      </DialogContent>
    </Dialog>
  );
}
