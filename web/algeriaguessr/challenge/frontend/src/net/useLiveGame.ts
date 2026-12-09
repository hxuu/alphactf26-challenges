import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type {
  DraftGuess,
  EncryptedImageInfo,
  ErrorData,
  HelloData,
  LobbyStateData,
  LeaderboardRow,
  PilotStateData,
  Role,
  RoundGoData,
  RoundPrepareData,
  RoundRevealData,
  SeatInfo,
  ServerMessage,
  SessionCompleteData,
  SessionCountdownData,
  SessionSnapshotData,
} from "../contracts/protocol";
import { api, resolveMediaUrl } from "./api";
import { getClientId } from "./clientId";
import { createObjectUrl, decryptAesGcm, fetchCiphertext, revokeObjectUrl } from "./crypto";
import { GameSocket, type ClockState, type ConnStatus } from "./ws";

export type Phase = "lobby" | "countdown" | "round" | "reveal" | "complete" | "voided";

export interface GameError extends ErrorData {
  id: number;
}

export interface LiveGameState {
  status: ConnStatus;
  clock: ClockState;
  hello: HelloData | null;
  role: Role;
  lobby: LobbyStateData | null;
  leaderboard: LeaderboardRow[];
  phase: Phase;
  sessionId: string | null;
  title: string | null;
  budget: number | null;
  round: number;
  totalRounds: number;
  multiplier: number;
  countdownEndsAt: number | null;
  deadlineAt: number | null;
  durationS: number | null;
  paused: boolean;
  pausedRemainingMs: number | null;
  submittedCount: number;
  activeTeams: number;
  youSubmitted: boolean;
  reveal: RoundRevealData | null;
  revealEndsAt: number | null;
  summary: SessionCompleteData | null;
  draft: DraftGuess;
  pilot: PilotStateData | null;
  seat: SeatInfo | null;
  voidReason: string | null;
  imageUrl: string | null;
  imageMeta: { width: number; height: number } | null;
  imagePreparing: boolean;
  imageError: string | null;
  errors: GameError[];
}

interface LiveGameOptions {
  enabled?: boolean;
  /** Fetch GET /api/lobby once for first paint / recovery. */
  bootstrap?: boolean;
  /** Stage displays observe only and never claim a pilot seat. */
  observeOnly?: boolean;
}

const initialState: LiveGameState = {
  status: "connecting",
  clock: { offset_ms: 0, rtt_ms: 0, synced: false },
  hello: null,
  role: "watcher",
  lobby: null,
  leaderboard: [],
  phase: "lobby",
  sessionId: null,
  title: null,
  budget: null,
  round: 0,
  totalRounds: 0,
  multiplier: 1,
  countdownEndsAt: null,
  deadlineAt: null,
  durationS: null,
  paused: false,
  pausedRemainingMs: null,
  submittedCount: 0,
  activeTeams: 0,
  youSubmitted: false,
  reveal: null,
  revealEndsAt: null,
  summary: null,
  draft: {},
  pilot: null,
  seat: null,
  voidReason: null,
  imageUrl: null,
  imageMeta: null,
  imagePreparing: false,
  imageError: null,
  errors: [],
};

function phaseFromSnapshot(state: SessionSnapshotData["state"]): Phase {
  switch (state) {
    case "COUNTDOWN":
      return "countdown";
    case "ROUND_ACTIVE":
    case "PAUSED":
      return "round";
    case "ROUND_REVEAL":
      return "reveal";
    case "SESSION_COMPLETE":
      return "complete";
    case "VOIDED":
      return "voided";
    default:
      return "lobby";
  }
}

function imageKey(sessionId: string, round: number): string {
  return `${sessionId}:${round}`;
}

export interface LiveGame extends LiveGameState {
  isPilot: boolean;
  now: () => number;
  send: GameSocket["send"];
  claimPilot: () => boolean;
  handOffPilot: () => boolean;
  updateDraft: (patch: DraftGuess) => void;
  submitGuess: (guess: { lat: number; lng: number; year: number }) => string | null;
  refreshLobby: () => Promise<void>;
  resetView: () => void;
  clearErrors: () => void;
  reconnect: () => void;
}

export function useLiveGame(options: LiveGameOptions = {}): LiveGame {
  const { enabled = true, bootstrap = true, observeOnly = false } = options;
  const clientId = useMemo(() => getClientId(), []);
  const [state, setState] = useState<LiveGameState>(initialState);
  const socketRef = useRef<GameSocket | null>(null);
  const stateRef = useRef(state);

  const cipherRef = useRef(new Map<string, ArrayBuffer>());
  const imagesRef = useRef(new Map<string, EncryptedImageInfo>());
  const fetchingRef = useRef(new Set<string>());
  const imageRoundRef = useRef<string | null>(null);
  const imageUrlRef = useRef<string | null>(null);
  const draftRoundRef = useRef(0);
  const pendingDraftRef = useRef<DraftGuess>({});
  const draftTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingSubmitRef = useRef<string | null>(null);
  const errorIdRef = useRef(0);

  useEffect(() => {
    stateRef.current = state;
  }, [state]);

  const clearImage = useCallback(() => {
    if (imageUrlRef.current) {
      revokeObjectUrl(imageUrlRef.current);
      imageUrlRef.current = null;
    }
    imageRoundRef.current = null;
    setState((prev) =>
      prev.imageUrl === null && prev.imageMeta === null
        ? prev
        : { ...prev, imageUrl: null, imageMeta: null, imagePreparing: false, imageError: null },
    );
  }, []);

  const pushError = useCallback((error: ErrorData) => {
    const id = ++errorIdRef.current;
    setState((prev) => ({ ...prev, errors: [...prev.errors, { ...error, id }].slice(-6) }));
  }, []);

  const showDecrypted = useCallback(
    async (
      sessionId: string,
      round: number,
      image: EncryptedImageInfo,
      keyBase64: string,
      ciphertext?: ArrayBuffer,
    ) => {
      const key = imageKey(sessionId, round);
      if (imageRoundRef.current === key && imageUrlRef.current) return;
      let bytes = ciphertext ?? cipherRef.current.get(key);
      try {
        if (!bytes) {
          bytes = await fetchCiphertext(resolveMediaUrl(image.url));
          cipherRef.current.set(key, bytes);
        }
        const decrypted = await decryptAesGcm({
          keyBase64,
          ivBase64: image.iv,
          ciphertext: bytes,
          mimeType: image.mime_type,
        });
        const url = createObjectUrl(decrypted.blob);
        if (imageUrlRef.current) revokeObjectUrl(imageUrlRef.current);
        imageUrlRef.current = url;
        imageRoundRef.current = key;
        setState((prev) => ({
          ...prev,
          imageUrl: url,
          imageMeta: { width: image.width, height: image.height },
          imagePreparing: false,
          imageError: null,
        }));
      } catch (err) {
        console.warn("round image decrypt failed", err);
        setState((prev) => ({
          ...prev,
          imagePreparing: false,
          imageError: err instanceof Error ? err.message : "Could not decrypt the photo",
        }));
      }
    },
    [],
  );

  const preloadCiphertext = useCallback(
    (sessionId: string, round: number, image: EncryptedImageInfo) => {
      const key = imageKey(sessionId, round);
      imagesRef.current.set(key, image);
      if (cipherRef.current.has(key) || fetchingRef.current.has(key)) return;
      fetchingRef.current.add(key);
      setState((prev) => ({ ...prev, imagePreparing: true, imageError: null }));
      fetchCiphertext(resolveMediaUrl(image.url))
        .then((bytes) => {
          cipherRef.current.set(key, bytes);
          setState((prev) => ({ ...prev, imagePreparing: false }));
          socketRef.current?.send("image_ready", { session_id: sessionId, round });
        })
        .catch((err: unknown) => {
          setState((prev) => ({
            ...prev,
            imagePreparing: false,
            imageError: err instanceof Error ? err.message : "Could not download the photo",
          }));
        })
        .finally(() => {
          fetchingRef.current.delete(key);
        });
    },
    [],
  );

  const applySnapshot = useCallback(
    (snap: SessionSnapshotData) => {
      const key = imageKey(snap.session_id, snap.round);
      if (imageRoundRef.current && imageRoundRef.current !== key) clearImage();
      if (snap.image) imagesRef.current.set(key, snap.image);
      if (snap.decrypt_key && snap.image) {
        void showDecrypted(snap.session_id, snap.round, snap.image, snap.decrypt_key, cipherRef.current.get(key));
      } else if (snap.image && snap.state === "COUNTDOWN") {
        preloadCiphertext(snap.session_id, snap.round, snap.image);
      }
      if (snap.draft) draftRoundRef.current = snap.round;
      setState((prev) => ({
        ...prev,
        sessionId: snap.session_id,
        title: snap.title,
        budget: snap.ctf_budget,
        phase: phaseFromSnapshot(snap.state),
        round: snap.round,
        totalRounds: snap.total_rounds,
        multiplier: snap.multiplier,
        countdownEndsAt: snap.countdown_ends_at ?? null,
        deadlineAt: snap.deadline_at ?? null,
        pausedRemainingMs: snap.paused_remaining_ms ?? null,
        paused: snap.state === "PAUSED",
        revealEndsAt: snap.reveal_ends_at ?? null,
        submittedCount: snap.submitted_count,
        activeTeams: snap.active_teams_count,
        youSubmitted: snap.you_submitted,
        reveal: snap.reveal ?? (prev.sessionId === snap.session_id ? prev.reveal : null),
        summary: snap.state === "SESSION_COMPLETE" ? prev.summary : null,
        draft: snap.draft ?? (draftRoundRef.current === snap.round ? prev.draft : {}),
        seat: snap.seat ?? prev.seat,
        role: snap.role,
        pilot: null,
        voidReason: null,
      }));
    },
    [clearImage, preloadCiphertext, showDecrypted],
  );

  const handleMessage = useCallback(
    (message: ServerMessage) => {
      const data = message.data;
      switch (message.type) {
        case "hello": {
          const hello = data as HelloData;
          setState((prev) => ({ ...prev, hello, role: hello.role }));
          break;
        }
        case "lobby_state": {
          setState((prev) => ({ ...prev, lobby: data as LobbyStateData }));
          break;
        }
        case "leaderboard": {
          const rows = (data as { rows?: LeaderboardRow[] }).rows ?? [];
          setState((prev) => ({ ...prev, leaderboard: rows }));
          break;
        }
        case "session_snapshot": {
          applySnapshot(data as SessionSnapshotData);
          break;
        }
        case "session_countdown": {
          const countdown = data as SessionCountdownData;
          clearImage();
          cipherRef.current.clear();
          imagesRef.current.clear();
          setState((prev) => ({
            ...prev,
            sessionId: countdown.session_id,
            title: countdown.title,
            budget: countdown.ctf_budget,
            totalRounds: countdown.total_rounds,
            countdownEndsAt: countdown.countdown_ends_at,
            phase: "countdown",
            round: 0,
            deadlineAt: null,
            multiplier: 1,
            paused: false,
            pausedRemainingMs: null,
            submittedCount: 0,
            activeTeams: 0,
            youSubmitted: false,
            reveal: null,
            revealEndsAt: null,
            summary: null,
            draft: {},
            pilot: null,
            voidReason: null,
          }));
          draftRoundRef.current = 0;
          break;
        }
        case "round_prepare": {
          const prepare = data as RoundPrepareData;
          setState((prev) => ({
            ...prev,
            round: prepare.round,
            totalRounds: prepare.total_rounds,
            durationS: prepare.duration_s,
            multiplier: prepare.multiplier,
            sessionId: prepare.session_id,
          }));
          preloadCiphertext(prepare.session_id, prepare.round, prepare.image);
          break;
        }
        case "round_go": {
          const go = data as RoundGoData;
          const key = imageKey(go.session_id, go.round);
          const image = imagesRef.current.get(key);
          const cipher = cipherRef.current.get(key);
          if (draftRoundRef.current !== go.round) {
            draftRoundRef.current = go.round;
            pendingDraftRef.current = {};
            setState((prev) => ({ ...prev, draft: {} }));
          }
          if (image) {
            void showDecrypted(go.session_id, go.round, image, go.decrypt_key, cipher);
          } else {
            setState((prev) => ({
              ...prev,
              imageError: "Photo unavailable — reconnect to retry",
              imagePreparing: false,
            }));
          }
          setState((prev) => ({
            ...prev,
            sessionId: go.session_id,
            round: go.round,
            deadlineAt: go.deadline_at,
            countdownEndsAt: null,
            phase: "round",
            paused: false,
            pausedRemainingMs: null,
            youSubmitted: false,
            submittedCount: 0,
            reveal: null,
            revealEndsAt: null,
          }));
          break;
        }
        case "round_extended": {
          const extended = data as { round: number; deadline_at: number };
          setState((prev) => (prev.round === extended.round ? { ...prev, deadlineAt: extended.deadline_at } : prev));
          break;
        }
        case "session_paused": {
          const paused = data as {
            paused: boolean;
            paused_remaining_ms?: number;
            deadline_at?: number;
          };
          setState((prev) => ({
            ...prev,
            paused: paused.paused,
            pausedRemainingMs: paused.paused ? paused.paused_remaining_ms ?? null : null,
            deadlineAt: paused.deadline_at ?? prev.deadlineAt,
          }));
          // A reconnect during PAUSED receives the encrypted image without the
          // key (the wire contract only allows decrypt_key in ACTIVE/REVEAL).
          // On resume, pull the authoritative snapshot so the key and photo
          // recover without waiting for the next round_prepare.
          if (!paused.paused) {
            void api<SessionSnapshotData>(`/api/session/current?client_id=${encodeURIComponent(clientId)}`)
              .then((snapshot) => {
                if (snapshot && typeof snapshot === "object" && "session_id" in snapshot) {
                  applySnapshot(snapshot);
                }
              })
              .catch(() => {
                // the next round_go will recover the image if this fails
              });
          }
          break;
        }
        case "round_voided": {
          const voided = data as { reason: string };
          pushError({ code: "round_voided", message: voided.reason || "Round voided by organizers" });
          break;
        }
        case "submit_ack": {
          const ack = data as { request_id: string };
          if (!pendingSubmitRef.current || pendingSubmitRef.current === ack.request_id) {
            pendingSubmitRef.current = null;
            setState((prev) => ({ ...prev, youSubmitted: true }));
          }
          break;
        }
        case "submission_progress": {
          const progress = data as { round: number; submitted_count: number; active_teams_count: number };
          setState((prev) =>
            prev.round === progress.round
              ? {
                  ...prev,
                  submittedCount: progress.submitted_count,
                  activeTeams: progress.active_teams_count,
                }
              : prev,
          );
          break;
        }
        case "pilot_state": {
          const pilot = data as PilotStateData;
          setState((prev) => {
            if (prev.round && pilot.round !== prev.round) return prev;
            return {
              ...prev,
              pilot,
              draft: {
                lat: pilot.lat ?? prev.draft.lat,
                lng: pilot.lng ?? prev.draft.lng,
                year: pilot.year ?? prev.draft.year,
              },
              youSubmitted: pilot.submitted ? true : prev.youSubmitted,
            };
          });
          break;
        }
        case "seat_state": {
          const seat = data as { seat: SeatInfo["status"]; pilot_client_id?: string; hold_until?: number };
          setState((prev) => {
            let role = prev.role;
            if (seat.seat === "vacant") role = "watcher";
            else if (seat.pilot_client_id) role = seat.pilot_client_id === clientId ? "pilot" : "watcher";
            return {
              ...prev,
              role,
              seat: { status: seat.seat, pilot_client_id: seat.pilot_client_id, hold_until: seat.hold_until },
            };
          });
          break;
        }
        case "round_reveal": {
          const reveal = data as RoundRevealData;
          const mine = reveal.submissions.find((s) => s.team_id === stateRef.current.hello?.team?.id);
          setState((prev) => ({
            ...prev,
            phase: "reveal",
            round: reveal.round,
            multiplier: reveal.multiplier,
            reveal,
            revealEndsAt: reveal.reveal_ends_at,
            deadlineAt: null,
            paused: false,
            pausedRemainingMs: null,
            leaderboard: reveal.leaderboard ?? prev.leaderboard,
            submittedCount: reveal.submissions.filter((s) => s.submitted).length,
            activeTeams: reveal.submissions.length,
            pilot: null,
            youSubmitted: mine?.submitted ?? prev.youSubmitted,
          }));
          void socketRef.current?.syncClock();
          break;
        }
        case "session_complete": {
          const summary = data as SessionCompleteData;
          clearImage();
          setState((prev) => ({
            ...prev,
            phase: "complete",
            summary,
            sessionId: summary.session_id,
            title: summary.title,
            budget: summary.ctf_budget,
            totalRounds: summary.rounds.length,
            deadlineAt: null,
            countdownEndsAt: null,
            reveal: null,
            revealEndsAt: null,
            imageUrl: null,
            imageMeta: null,
            paused: false,
          }));
          break;
        }
        case "session_voided": {
          const voided = data as { reason: string };
          setState((prev) => ({ ...prev, phase: "voided", voidReason: voided.reason }));
          break;
        }
        case "error": {
          const error = data as ErrorData;
          if (error.request_id && pendingSubmitRef.current === error.request_id) {
            pendingSubmitRef.current = null;
            setState((prev) => ({ ...prev, youSubmitted: false }));
          }
          pushError(error);
          break;
        }
        default:
          break;
      }
    },
    [applySnapshot, clearImage, clientId, preloadCiphertext, pushError, showDecrypted],
  );

  const handlerRef = useRef(handleMessage);

  useEffect(() => {
    handlerRef.current = handleMessage;
  }, [handleMessage]);

  useEffect(() => {
    if (!enabled) return;
    const socket = new GameSocket({
      clientId,
      onMessage: (message) => handlerRef.current(message),
      onStatus: (status) => setState((prev) => ({ ...prev, status })),
      onClock: (clock) => setState((prev) => ({ ...prev, clock })),
    });
    socketRef.current = socket;
    socket.connect();
    return () => {
      socket.disconnect();
      socketRef.current = null;
      if (draftTimerRef.current) clearTimeout(draftTimerRef.current);
      if (imageUrlRef.current) revokeObjectUrl(imageUrlRef.current);
      imageUrlRef.current = null;
      cipherRef.current.clear();
      imagesRef.current.clear();
    };
  }, [clientId, enabled]);

  // Reconnect immediately when the tab comes back online / visible.
  useEffect(() => {
    if (!enabled) return;
    const onOnline = () => socketRef.current?.connect();
    const onVisible = () => {
      if (document.visibilityState === "visible") socketRef.current?.connect();
    };
    window.addEventListener("online", onOnline);
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.removeEventListener("online", onOnline);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [enabled]);

  useEffect(() => {
    if (!bootstrap) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await api<{
          sessions: LobbyStateData["sessions"];
          leaderboard: LeaderboardRow[];
          your_ctf_points?: number;
          your_rank?: number;
          active_session_id?: string;
          activeSessionId?: string;
        }>("/api/lobby");
        if (cancelled) return;
        setState((prev) => ({
          ...prev,
          lobby: prev.lobby ?? {
            sessions: response.sessions ?? [],
            leaderboard: response.leaderboard ?? [],
            your_ctf_points: response.your_ctf_points,
            your_rank: response.your_rank,
            active_session_id: response.active_session_id ?? response.activeSessionId,
          },
          leaderboard: prev.leaderboard.length ? prev.leaderboard : response.leaderboard ?? [],
        }));
      } catch {
        // WS remains the source of truth; REST is first paint only.
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [bootstrap]);

  const flushDraft = useCallback(() => {
    draftTimerRef.current = null;
    const pending = pendingDraftRef.current;
    pendingDraftRef.current = {};
    const sessionId = stateRef.current.sessionId;
    const round = stateRef.current.round;
    if (!sessionId || !round || Object.keys(pending).length === 0) return;
    socketRef.current?.send("pilot_update", { session_id: sessionId, round, ...pending });
  }, []);

  const updateDraft = useCallback(
    (patchGuess: DraftGuess) => {
      const current = stateRef.current;
      if (current.role !== "pilot" || current.youSubmitted) return;
      setState((prev) => ({ ...prev, draft: { ...prev.draft, ...patchGuess } }));
      pendingDraftRef.current = { ...pendingDraftRef.current, ...patchGuess };
      if (!draftTimerRef.current) draftTimerRef.current = setTimeout(flushDraft, 100);
    },
    [flushDraft],
  );

  const send = useCallback<GameSocket["send"]>((type, payload) => {
    return socketRef.current?.send(type, payload) ?? false;
  }, []);

  const claimPilot = useCallback(() => {
    if (observeOnly) return false;
    const sessionId = stateRef.current.sessionId;
    if (!sessionId) return false;
    return socketRef.current?.send("claim_pilot", { session_id: sessionId }) ?? false;
  }, [observeOnly]);

  const handOffPilot = useCallback(() => {
    if (observeOnly) return false;
    const sessionId = stateRef.current.sessionId;
    if (!sessionId) return false;
    return socketRef.current?.send("hand_off_pilot", { session_id: sessionId }) ?? false;
  }, [observeOnly]);

  const submitGuess = useCallback(
    (guess: { lat: number; lng: number; year: number }) => {
      const current = stateRef.current;
      if (current.role !== "pilot" || current.youSubmitted || !current.sessionId || !current.round) {
        return null;
      }
      const requestId =
        typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
          ? crypto.randomUUID()
          : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
      pendingSubmitRef.current = requestId;
      setState((prev) => ({ ...prev, youSubmitted: true }));
      const ok = socketRef.current?.send("submit", {
        session_id: current.sessionId,
        round: current.round,
        lat: guess.lat,
        lng: guess.lng,
        year: guess.year,
        request_id: requestId,
        client_ts: Date.now(),
      });
      if (!ok) {
        pendingSubmitRef.current = null;
        setState((prev) => ({ ...prev, youSubmitted: false }));
        pushError({ code: "offline", message: "Not connected — try again in a moment" });
        return null;
      }
      return requestId;
    },
    [pushError],
  );

  const refreshLobby = useCallback(async () => {
    try {
      const response = await api<{
        sessions: LobbyStateData["sessions"];
        leaderboard: LeaderboardRow[];
        your_ctf_points?: number;
        your_rank?: number;
        active_session_id?: string;
      }>("/api/lobby");
      setState((prev) => ({
        ...prev,
        lobby: {
          sessions: response.sessions ?? [],
          leaderboard: response.leaderboard ?? [],
          your_ctf_points: response.your_ctf_points,
          your_rank: response.your_rank,
          active_session_id: response.active_session_id,
        },
        leaderboard: response.leaderboard ?? prev.leaderboard,
      }));
    } catch {
      // keep whatever the socket delivered
    }
  }, []);

  const resetView = useCallback(() => {
    clearImage();
    setState((prev) => ({
      ...prev,
      phase: "lobby",
      sessionId: null,
      title: null,
      budget: null,
      round: 0,
      totalRounds: 0,
      multiplier: 1,
      countdownEndsAt: null,
      deadlineAt: null,
      durationS: null,
      paused: false,
      pausedRemainingMs: null,
      submittedCount: 0,
      activeTeams: 0,
      youSubmitted: false,
      reveal: null,
      revealEndsAt: null,
      summary: null,
      draft: {},
      pilot: null,
      seat: null,
      voidReason: null,
      imageUrl: null,
      imageMeta: null,
      imagePreparing: false,
      imageError: null,
      errors: [],
    }));
    void refreshLobby();
  }, [clearImage, refreshLobby]);

  const clearErrors = useCallback(() => setState((prev) => ({ ...prev, errors: [] })), []);
  const reconnect = useCallback(() => socketRef.current?.connect(), []);
  const now = useCallback(() => socketRef.current?.serverNow() ?? Date.now(), []);

  return {
    ...state,
    isPilot: state.role === "pilot" && !observeOnly,
    now,
    send,
    claimPilot,
    handOffPilot,
    updateDraft,
    submitGuess,
    refreshLobby,
    resetView,
    clearErrors,
    reconnect,
  };
}
