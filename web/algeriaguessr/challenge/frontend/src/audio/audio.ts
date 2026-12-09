// Synthesized Web Audio cues. Zero audio files: every sound is oscillators and
// filtered noise. Unlocks on the first pointerdown/keydown; mute persists.

const STORAGE_KEY = "ag_muted";

type Listener = () => void;

class AudioEngine {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private listeners = new Set<Listener>();
  private muted = readMuted();
  private unlocked = false;
  private unlockBound = false;

  constructor() {
    if (typeof document !== "undefined") {
      document.documentElement.dataset.muted = this.muted ? "true" : "false";
    }
  }

  isMuted(): boolean {
    return this.muted;
  }

  setMuted(muted: boolean): void {
    if (this.muted === muted) return;
    this.muted = muted;
    try {
      localStorage.setItem(STORAGE_KEY, muted ? "1" : "0");
    } catch {
      // storage unavailable
    }
    if (typeof document !== "undefined") {
      document.documentElement.dataset.muted = muted ? "true" : "false";
    }
    for (const listener of this.listeners) listener();
  }

  toggle(): boolean {
    this.setMuted(!this.muted);
    return this.muted;
  }

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): boolean => this.muted;

  /** Call from the first user gesture. Safe to call repeatedly. */
  unlock = (): void => {
    this.unlocked = true;
    if (this.muted) return;
    const ctx = this.ensureContext();
    if (ctx && ctx.state === "suspended") void ctx.resume();
  };

  /** Install one-shot global unlock listeners (pointerdown + keydown). */
  bindUnlock(): void {
    if (this.unlockBound || typeof window === "undefined") return;
    this.unlockBound = true;
    const handler = () => {
      this.unlock();
      window.removeEventListener("pointerdown", handler, true);
      window.removeEventListener("keydown", handler, true);
    };
    window.addEventListener("pointerdown", handler, true);
    window.addEventListener("keydown", handler, true);
  }

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (this.ctx) return this.ctx;
    const Ctor =
      window.AudioContext ??
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctor) return null;
    try {
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = 0.9;
      this.master.connect(this.ctx.destination);
      return this.ctx;
    } catch {
      return null;
    }
  }

  private ready(): AudioContext | null {
    if (this.muted) return null;
    const ctx = this.ensureContext();
    if (!ctx) return null;
    if (ctx.state === "suspended" && this.unlocked) void ctx.resume();
    return ctx;
  }

  private get reduced(): boolean {
    return (
      typeof window !== "undefined" &&
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  private tone(options: {
    at?: number;
    freq: number;
    duration: number;
    type?: OscillatorType;
    gain?: number;
    glideTo?: number;
    attack?: number;
  }): void {
    const ctx = this.ready();
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + (options.at ?? 0);
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = options.type ?? "sine";
    osc.frequency.setValueAtTime(Math.max(30, options.freq), start);
    if (options.glideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(30, options.glideTo), start + options.duration);
    const peak = Math.max(0.0001, options.gain ?? 0.08);
    const attack = options.attack ?? 0.008;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(peak, start + attack);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + options.duration);
    osc.connect(gain).connect(this.master);
    osc.start(start);
    osc.stop(start + options.duration + 0.02);
  }

  private noise(options: { duration: number; gain?: number; from?: number; to?: number; at?: number }): void {
    const ctx = this.ready();
    if (!ctx || !this.master) return;
    const start = ctx.currentTime + (options.at ?? 0);
    const frames = Math.max(1, Math.floor(ctx.sampleRate * options.duration));
    const buffer = ctx.createBuffer(1, frames, ctx.sampleRate);
    const channel = buffer.getChannelData(0);
    for (let i = 0; i < frames; i += 1) {
      channel[i] = (Math.random() * 2 - 1) * (1 - i / frames);
    }
    const source = ctx.createBufferSource();
    source.buffer = buffer;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.Q.value = 1.1;
    filter.frequency.setValueAtTime(options.from ?? 320, start);
    filter.frequency.exponentialRampToValueAtTime(options.to ?? 1800, start + options.duration);
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(options.gain ?? 0.05, start);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + options.duration);
    source.connect(filter).connect(gain).connect(this.master);
    source.start(start);
    source.stop(start + options.duration + 0.02);
  }

  /** Session countdown tick / round timer tick. `urgent` is the last 5 s. */
  tick(urgent = false): void {
    this.tone({
      freq: urgent ? 1180 : 760,
      duration: urgent ? 0.09 : 0.055,
      type: "triangle",
      gain: urgent ? 0.13 : 0.07,
    });
  }

  /** Image unlocked at round_go. */
  roundGo(): void {
    if (this.reduced) {
      this.tone({ freq: 660, duration: 0.18, type: "sine", gain: 0.1 });
      return;
    }
    this.tone({ freq: 523.25, duration: 0.14, type: "sine", gain: 0.08 });
    this.tone({ freq: 659.25, at: 0.09, duration: 0.16, type: "sine", gain: 0.09 });
    this.tone({ freq: 987.77, at: 0.18, duration: 0.3, type: "sine", gain: 0.1 });
  }

  submit(): void {
    this.tone({ freq: 330, duration: 0.06, type: "square", gain: 0.045 });
    this.tone({ freq: 660, at: 0.045, duration: 0.1, type: "sine", gain: 0.06 });
  }

  /** Reveal transition. */
  reveal(): void {
    if (!this.reduced) this.noise({ duration: 0.42, gain: 0.05, from: 220, to: 2400 });
    this.tone({ freq: 196, duration: 0.5, type: "sine", gain: 0.06, glideTo: 392 });
  }

  /** Gold truth star. */
  star(): void {
    this.tone({ freq: 1567.98, duration: 0.34, type: "sine", gain: 0.075 });
    this.tone({ freq: 2093, at: 0.02, duration: 0.42, type: "sine", gain: 0.05 });
  }

  /** Session complete fanfare. */
  fanfare(): void {
    const notes = this.reduced ? [523.25, 783.99] : [523.25, 659.25, 783.99, 1046.5];
    notes.forEach((freq, index) => {
      this.tone({ freq, at: index * 0.12, duration: 0.3, type: "triangle", gain: 0.075 });
    });
    if (!this.reduced) {
      this.tone({ freq: 1567.98, at: notes.length * 0.12, duration: 0.9, type: "sine", gain: 0.055 });
    }
  }
}

function readMuted(): boolean {
  if (typeof localStorage === "undefined") return false;
  try {
    return localStorage.getItem(STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

export const audio = new AudioEngine();
