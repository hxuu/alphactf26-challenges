import { Compass, Hand, Keyboard, Target } from "lucide-react";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";

const RULES = [
  { icon: Target, label: "Pin the camera location", detail: "Up to 700 points." },
  { icon: Compass, label: "Pick the year", detail: "Up to 300 points." },
  { icon: Hand, label: "Pilot submits", detail: "Watchers follow the live pin." },
];

const SHORTCUTS = [
  ["M", "Expand map"],
  ["Enter", "Submit"],
  ["+ − 0", "Zoom photo"],
  ["S", "Mute"],
];

export function HelpOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      title="How to play"
      onClose={onClose}
      size="md"
      footer={
        <Button onClick={onClose} className="gap-1.5">
          <Compass className="size-4" aria-hidden="true" />
          Got it
        </Button>
      }
    >
      <div className="grid gap-6 sm:grid-cols-2">
        <ul className="space-y-3">
          {RULES.map(({ icon: Icon, label, detail }) => (
            <li key={label} className="flex items-start gap-2.5">
              <Icon className="mt-0.5 size-4 shrink-0 text-primary" aria-hidden="true" />
              <span className="text-[13px] leading-snug">
                <strong className="font-medium">{label}</strong>
                <span className="block text-[11px] text-muted-foreground">{detail}</span>
              </span>
            </li>
          ))}
        </ul>

        <div>
          <div className="mb-2 flex items-center gap-1.5 font-data text-[9px] tracking-[0.1em] text-muted-foreground uppercase">
            <Keyboard className="size-3" aria-hidden="true" />
            Shortcuts
          </div>
          <dl className="space-y-1.5">
            {SHORTCUTS.map(([key, action]) => (
              <div key={key} className="flex items-center justify-between gap-3 text-[12px]">
                <dt>
                  <Kbd>{key}</Kbd>
                </dt>
                <dd className="text-muted-foreground">{action}</dd>
              </div>
            ))}
          </dl>
        </div>
      </div>
    </Modal>
  );
}
