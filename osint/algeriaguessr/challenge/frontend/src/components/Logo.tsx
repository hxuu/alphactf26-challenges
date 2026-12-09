import { Link } from "react-router-dom";
import { cn } from "@/lib/utils";

export function Logo({
  to = "/",
  className,
  tone = "default",
}: {
  to?: string;
  className?: string;
  tone?: "default" | "inverse";
}) {
  const inverse = tone === "inverse";
  return (
    <Link
      to={to}
      className={cn("group inline-flex items-center gap-2.5 outline-none", className)}
      aria-label="AlgeriaGuessr home"
    >
      <span
        className={cn(
          "grid size-9 place-items-center rounded-xl text-[10px] font-semibold tracking-[0.12em] shadow-sm transition-transform duration-300 group-hover:-rotate-6",
          inverse ? "bg-background text-foreground" : "bg-foreground text-background",
        )}
      >
        AG
      </span>
      <span
        className={cn(
          "font-display text-[1.35rem] leading-none tracking-[-0.02em]",
          inverse ? "text-background" : "text-foreground",
        )}
      >
        AlgeriaGuessr
      </span>
    </Link>
  );
}
