import { CLOCK_SYNC_SAMPLES, PROTOCOL_VERSION } from "../contracts/constants";
import type { ClientMessage, HelloData, PongData, ServerMessage } from "../contracts/protocol";
import { wsUrl } from "./api";

export type ConnStatus = "connecting" | "open" | "reconnecting" | "offline" | "closed";

export interface ClockState {
  offset_ms: number;
  rtt_ms: number;
  synced: boolean;
}

export interface GameSocketOptions {
  clientId: string;
  onMessage: (message: ServerMessage) => void;
  onStatus?: (status: ConnStatus) => void;
  onHello?: (hello: HelloData) => void;
  onClock?: (clock: ClockState) => void;
}

type SendPayloads = {
  claim_pilot: { session_id: string };
  hand_off_pilot: { session_id: string };
  image_ready: { session_id: string; round: number };
  pilot_update: { session_id: string; round: number; lat?: number; lng?: number; year?: number };
  submit: {
    session_id: string;
    round: number;
    lat: number;
    lng: number;
    year: number;
    request_id: string;
    client_ts: number;
  };
  ping: { client_send: number };
};

const PING_SPACING_MS = 90;
const PING_TIMEOUT_MS = 2500;
const MAX_BACKOFF_MS = 10000;

export class GameSocket {
  private readonly options: GameSocketOptions;
  private socket: WebSocket | null = null;
  private attempt = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | null = null;
  private pingTimer: ReturnType<typeof setTimeout> | null = null;
  private closedByUser = false;
  private seq = 0;

  private status: ConnStatus = "closed";
  private clock: ClockState = { offset_ms: 0, rtt_ms: 0, synced: false };
  private serverAnchor: number | null = null;
  private pingSamples = new Map<number, number>();
  private syncPromise: Promise<ClockState> | null = null;
  private syncResolve: (() => void) | null = null;

  constructor(options: GameSocketOptions) {
    this.options = options;
  }

  getStatus(): ConnStatus {
    return this.status;
  }

  getClock(): ClockState {
    return this.clock;
  }

  /** Estimated server wall-clock time from the monotonic performance clock. */
  serverNow(): number {
    if (this.serverAnchor === null) return Date.now();
    return performance.now() + this.serverAnchor;
  }

  connect(): void {
    if (
      this.socket &&
      (this.socket.readyState === WebSocket.OPEN || this.socket.readyState === WebSocket.CONNECTING)
    ) {
      return;
    }
    this.closedByUser = false;
    this.open();
  }

  disconnect(): void {
    this.closedByUser = true;
    this.clearReconnect();
    this.clearPing();
    if (this.socket) {
      try {
        this.socket.close(1000, "client disconnect");
      } catch {
        // ignore
      }
      this.socket = null;
    }
    this.setStatus("closed");
  }

  send<K extends keyof SendPayloads>(type: K, data: SendPayloads[K]): boolean {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) return false;
    const message = {
      v: PROTOCOL_VERSION,
      type,
      seq: ++this.seq,
      ts: Date.now(),
      data,
    } as ClientMessage;
    try {
      this.socket.send(JSON.stringify(message));
      return true;
    } catch {
      return false;
    }
  }

  /** Send CLOCK_SYNC_SAMPLES pings and keep the lowest-RTT offset. */
  syncClock(): Promise<ClockState> {
    if (this.syncPromise) return this.syncPromise;
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      return Promise.resolve(this.clock);
    }
    this.pingSamples.clear();
    this.syncPromise = new Promise<ClockState>((resolve) => {
      let sent = 0;
      this.syncResolve = () => {
        resolve(this.clock);
        this.syncPromise = null;
        this.syncResolve = null;
      };
      const sendNext = () => {
        if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
          this.finishSync();
          return;
        }
        const clientSend = Date.now();
        this.pingSamples.set(clientSend, performance.now());
        const ok = this.send("ping", { client_send: clientSend });
        if (!ok) {
          this.finishSync();
          return;
        }
        sent += 1;
        if (sent < CLOCK_SYNC_SAMPLES) {
          this.pingTimer = setTimeout(sendNext, PING_SPACING_MS);
        } else {
          this.pingTimer = setTimeout(() => this.finishSync(), PING_TIMEOUT_MS);
        }
      };
      sendNext();
    });
    return this.syncPromise;
  }

  private finishSync(): void {
    this.clearPing();
    if (this.syncResolve) this.syncResolve();
  }

  private handlePong(data: PongData): void {
    const receivedAt = performance.now();
    const sentAt = this.pingSamples.get(data.client_send);
    if (sentAt === undefined) return;
    this.pingSamples.delete(data.client_send);
    const rtt = Math.max(0, receivedAt - sentAt);
    if (!this.clock.synced || rtt <= this.clock.rtt_ms) {
      // server time at receipt = server_time + one-way latency
      const anchor = data.server_time + rtt / 2 - receivedAt;
      this.serverAnchor = anchor;
      this.clock = {
        offset_ms: data.server_time + rtt / 2 - Date.now(),
        rtt_ms: rtt,
        synced: true,
      };
      this.options.onClock?.(this.clock);
    }
    if (this.pingSamples.size === 0) this.finishSync();
  }

  private open(): void {
    this.clearReconnect();
    this.setStatus(this.attempt === 0 ? "connecting" : "reconnecting");
    let socket: WebSocket;
    try {
      socket = new WebSocket(wsUrl("/ws", { client_id: this.options.clientId }));
    } catch {
      this.scheduleReconnect();
      return;
    }
    this.socket = socket;

    socket.onopen = () => {
      this.attempt = 0;
      this.setStatus("open");
      void this.syncClock();
    };

    socket.onmessage = (event) => {
      if (typeof event.data !== "string") return;
      let message: ServerMessage;
      try {
        message = JSON.parse(event.data) as ServerMessage;
      } catch {
        return;
      }
      if (!message || typeof message.type !== "string") return;
      if (message.type === "pong") {
        this.handlePong(message.data as PongData);
        return;
      }
      if (message.type === "hello") {
        const hello = message.data as HelloData;
        this.options.onHello?.(hello);
        void this.syncClock();
      }
      this.options.onMessage(message);
    };

    socket.onerror = () => {
      // onclose always follows; keep the indicator honest in the meantime.
      if (this.status === "open") this.setStatus("reconnecting");
    };

    socket.onclose = () => {
      if (this.socket === socket) this.socket = null;
      this.clearPing();
      this.syncPromise = null;
      this.syncResolve = null;
      if (this.closedByUser) {
        this.setStatus("closed");
        return;
      }
      this.scheduleReconnect();
    };
  }

  private scheduleReconnect(): void {
    this.clearReconnect();
    this.attempt += 1;
    this.setStatus(navigator.onLine === false ? "offline" : "reconnecting");
    const base = Math.min(MAX_BACKOFF_MS, 400 * 2 ** Math.min(this.attempt - 1, 6));
    const jitter = Math.random() * Math.min(400, base / 2);
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = null;
      if (navigator.onLine === false) {
        this.setStatus("offline");
        this.scheduleReconnect();
        return;
      }
      this.open();
    }, base + jitter);
  }

  private clearReconnect(): void {
    if (this.reconnectTimer) {
      clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
  }

  private clearPing(): void {
    if (this.pingTimer) {
      clearTimeout(this.pingTimer);
      this.pingTimer = null;
    }
  }

  private setStatus(status: ConnStatus): void {
    if (this.status === status) return;
    this.status = status;
    this.options.onStatus?.(status);
  }
}

export function connectionLabel(status: ConnStatus): string {
  switch (status) {
    case "open":
      return "Live";
    case "connecting":
      return "Connecting";
    case "reconnecting":
      return "Reconnecting";
    case "offline":
      return "Offline";
    default:
      return "Disconnected";
  }
}
