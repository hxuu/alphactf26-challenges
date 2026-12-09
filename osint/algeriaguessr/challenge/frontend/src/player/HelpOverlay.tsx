import { Compass, Hand, Keyboard, Target } from "lucide-react";
import { Modal } from "../components/Modal";
import { Button } from "@/components/ui/button";
import { Kbd } from "@/components/ui/kbd";
import { Separator } from "@/components/ui/separator";

export function HelpOverlay({ open, onClose }: { open: boolean; onClose: () => void }) {
  return (
    <Modal
      open={open}
      title="How to play AlgeriaGuessr"
      subtitle="Free-for-all · one photo · sixteen teams"
      onClose={onClose}
      size="lg"
      footer={
        <Button onClick={onClose} className="gap-1.5">
          <Compass className="size-4" aria-hidden="true" />
          Got it
        </Button>
      }
    >
      <div className="help-grid grid gap-7 md:grid-cols-2">
        <section className="space-y-3">
          <div className="flex items-center gap-2">
            <span className="grid size-8 place-items-center rounded-lg bg-primary/10 text-primary">
              <Target className="size-4" aria-hidden="true" />
            </span>
            <h3 className="text-sm font-semibold">The round</h3>
          </div>
          <p className="text-[13px] leading-relaxed text-muted-foreground">
            Every team sees the same Algerian photo at the same instant. As the pilot, place a pin on the exact camera
            location and choose the year the photo was taken, then submit.
          </p>
          <ul className="space-y-2 text-[12.5px] leading-relaxed text-muted-foreground">
            <li className="flex gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
              <span>
                <strong className="font-medium text-foreground">Location:</strong> up to 700 points inside a 150 km
                radius, linear to zero.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
              <span>
                <strong className="font-medium text-foreground">Year:</strong> up to 300 points, linear to zero at 20
                years off.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-primary" aria-hidden="true" />
              <span>
                <strong className="font-medium text-foreground">Multiplier:</strong> some rounds are worth x1.5 or x2.
              </span>
            </li>
            <li className="flex gap-2">
              <span className="mt-1 size-1.5 shrink-0 rounded-full bg-gold" aria-hidden="true" />
              <span>
                <strong className="font-medium text-foreground">Auto-submit:</strong> a placed pin plus a chosen year
                submits automatically at 0:00.
              </span>
            </li>
          </ul>
        </section>

        <section className="space-y-5">
          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-gold/15 text-gold-foreground">
                <Hand className="size-4" aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold">Pilot & watchers</h3>
            </div>
            <p className="text-[13px] leading-relaxed text-muted-foreground">
              One tab per team is the pilot. Teammates watch the same screen read-only with the pilot's live pin and
              year. The pilot can Hand Off at any time; if the pilot disconnects, the seat is held for 15 seconds for an
              F5 reload, then any teammate can Take Over.
            </p>
          </div>

          <Separator />

          <div className="space-y-3">
            <div className="flex items-center gap-2">
              <span className="grid size-8 place-items-center rounded-lg bg-secondary text-muted-foreground">
                <Keyboard className="size-4" aria-hidden="true" />
              </span>
              <h3 className="text-sm font-semibold">Shortcuts</h3>
            </div>
            <dl className="shortcut-list space-y-2.5">
              <div className="flex items-start gap-3">
                <dt className="shrink-0">
                  <Kbd>M</Kbd>
                </dt>
                <dd className="text-[12px] leading-relaxed text-muted-foreground">
                  Expand the map without losing image zoom
                </dd>
              </div>
              <div className="flex items-start gap-3">
                <dt className="shrink-0">
                  <Kbd>Enter</Kbd>
                </dt>
                <dd className="text-[12px] leading-relaxed text-muted-foreground">
                  Submit when no field or button is focused
                </dd>
              </div>
              <div className="flex items-start gap-3">
                <dt className="flex shrink-0 gap-1">
                  <Kbd>+</Kbd> <Kbd>−</Kbd> <Kbd>0</Kbd>
                </dt>
                <dd className="text-[12px] leading-relaxed text-muted-foreground">
                  Zoom the photo in, out, or reset
                </dd>
              </div>
              <div className="flex items-start gap-3">
                <dt className="shrink-0">
                  <Kbd>S</Kbd>
                </dt>
                <dd className="text-[12px] leading-relaxed text-muted-foreground">
                  Mute or unmute the synthesized cues
                </dd>
              </div>
            </dl>
          </div>
        </section>
      </div>
    </Modal>
  );
}
