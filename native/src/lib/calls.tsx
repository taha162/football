import { createContext, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { siteApi } from "./api";
import { useAuth } from "./auth";
import { callAudio, getMic, playRemote, RTCIceCandidate, RTCPeerConnection, RTCSessionDescription, rtcSupported } from "./rtc";
import { publicUrl, supabase } from "./supabase";

/**
 * Voice calls between the two members of a direct conversation, the same
 * calls as on the site (components/calls/call-provider.tsx), so a phone and a
 * browser can call each other.
 *
 * The sound goes phone to phone (WebRTC). The database rings the other person
 * (a `calls` row), carries the connection set-up (`call_signals`), and records
 * how the call ended. Both arrive live through Supabase Realtime, with
 * check-ins every few seconds as a fallback, so a missed live update can't
 * leave a call hanging. A call rings where the app or the site is open;
 * otherwise the person called gets a missed-call notification.
 */

export interface CallPeer {
  id: string;
  name: string;
  avatarUrl: string | null;
}
export type CallPhase = "idle" | "outgoing" | "incoming" | "connecting" | "active" | "ended";
export type CallNote = "ended" | "noAnswer" | "busy" | "failed" | "micDenied" | "unsupported" | "blocked" | "unavailable" | "rateLimited" | "error";

export interface CallView {
  phase: CallPhase;
  peer: CallPeer | null;
  ringing: boolean;
  connectedAt: number | null;
  durationAtEnd: number | null;
  note: CallNote | null;
  muted: boolean;
  speaker: boolean;
  reconnecting: boolean;
  minimized: boolean;
}

const IDLE: CallView = { phase: "idle", peer: null, ringing: false, connectedAt: null, durationAtEnd: null, note: null, muted: false, speaker: true, reconnecting: false, minimized: false };

const HEARTBEAT_MS = 8_000;
const INCOMING_CHECK_MS = 4_000;
const RING_TIMEOUT_MS = 45_000;
const INCOMING_TIMEOUT_MS = 55_000;
const CONNECT_TIMEOUT_MS = 30_000;
const RECONNECT_GRACE_MS = 15_000;
const SUBSCRIBE_WAIT_MS = 5_000;
const NOTE_MS = 2_600;
const OPEN = ["ringing", "active"];

type CallRow = { id: string; caller_id: string; callee_id: string; status: string };
type SignalRow = { id: number; call_id: string; sender_id: string; kind: string; payload: Record<string, unknown> };
// Both WebRTCs (the phone's and the browser's) share this much.
type Peer = {
  addTrack: (track: unknown, stream: unknown) => unknown;
  addEventListener: (type: string, fn: (e: never) => void) => void;
  createOffer: (o?: object) => Promise<{ type: string; sdp?: string }>;
  createAnswer: () => Promise<{ type: string; sdp?: string }>;
  setLocalDescription: (d: unknown) => Promise<void>;
  setRemoteDescription: (d: unknown) => Promise<void>;
  addIceCandidate: (c: unknown) => Promise<void>;
  close: () => void;
  signalingState: string;
  remoteDescription: unknown;
  connectionState: string;
  iceConnectionState: string;
};
type Stream = { getTracks: () => { stop: () => void; enabled: boolean; kind: string }[]; getAudioTracks: () => { enabled: boolean }[] };

function noteFor(message: string): CallNote {
  if (message === "user_busy") return "busy";
  if (message === "user_blocked") return "blocked";
  if (message === "rate_limited") return "rateLimited";
  if (["user_not_found", "conversation_not_found", "conversation_locked", "profile_incomplete"].includes(message)) return "unavailable";
  return "error";
}

function createEngine(setView: (fn: (v: CallView) => CallView) => void) {
  const l = {
    me: null as string | null,
    callId: null as string | null,
    role: null as "caller" | "callee" | null,
    phase: "idle" as CallPhase,
    connectedAt: null as number | null,
    pc: null as Peer | null,
    peerWait: null as unknown as Promise<Peer | null>,
    peerResolve: (_: Peer | null) => undefined as void,
    local: null as Stream | null,
    channel: null as RealtimeChannel | null,
    seen: new Set<number>(),
    chain: Promise.resolve(),
    pending: [] as Record<string, unknown>[],
    ice: null as Promise<RTCIceServer[]> | null,
    timeouts: new Set<ReturnType<typeof setTimeout>>(),
    heartbeat: null as ReturnType<typeof setInterval> | null,
    offered: false,
    muted: false,
    speaker: true,
    audioOn: false,
    generation: 0,
  };
  const resetWait = () => {
    l.peerWait = new Promise((resolve) => (l.peerResolve = resolve));
  };
  resetWait();
  const db = () => supabase();
  const patch = (p: Partial<CallView>) => setView((v) => ({ ...v, ...p }));
  const setPhase = (phase: CallPhase, p: Partial<CallView> = {}) => {
    l.phase = phase;
    patch({ phase, ...p });
  };
  const later = (fn: () => void, ms: number) => {
    const id = setTimeout(() => {
      l.timeouts.delete(id);
      fn();
    }, ms);
    l.timeouts.add(id);
  };
  const current = (gen: number) => l.generation === gen;

  function teardown() {
    l.generation++;
    for (const id of l.timeouts) clearTimeout(id);
    l.timeouts.clear();
    if (l.heartbeat) clearInterval(l.heartbeat);
    l.heartbeat = null;
    l.pc?.close();
    l.pc = null;
    l.peerResolve(null);
    resetWait();
    l.local?.getTracks().forEach((t) => t.stop());
    l.local = null;
    if (l.channel) void db().removeChannel(l.channel);
    l.channel = null;
    if (l.audioOn) callAudio.stop();
    else callAudio.stopRing();
    l.audioOn = false;
    playRemote(null);
    l.callId = null;
    l.role = null;
    l.seen = new Set();
    l.chain = Promise.resolve();
    l.pending = [];
    l.ice = null;
    l.offered = false;
    l.connectedAt = null;
    l.muted = false;
    l.speaker = true;
  }

  function finish(note: CallNote | null) {
    const started = l.connectedAt;
    const duration = started ? Math.round((Date.now() - started) / 1000) : null;
    teardown();
    if (!note) {
      l.phase = "idle";
      setView(() => IDLE);
      return;
    }
    l.phase = "ended";
    setView((v) => ({ ...IDLE, phase: "ended", peer: v.peer, note, durationAtEnd: note === "ended" ? duration : null }));
    const gen = l.generation;
    later(() => {
      if (current(gen) && l.phase === "ended") {
        l.phase = "idle";
        setView(() => IDLE);
      }
    }, NOTE_MS);
  }

  async function endOnServer(callId: string | null, reason: "hangup" | "decline" | "failed" | "timeout") {
    if (callId) await db().rpc("end_call", { p_call_id: callId, p_reason: reason });
  }

  function startHeartbeat(ms: number) {
    const gen = l.generation;
    const id = l.callId;
    if (l.heartbeat) clearInterval(l.heartbeat);
    l.heartbeat = setInterval(async () => {
      if (!current(gen) || !id) return;
      const { data, error } = await db().rpc("call_heartbeat", { p_call_id: id });
      if (!current(gen) || error) return;
      onStatus(id, String(data));
      // Set-up messages a live update may have dropped.
      if (current(gen) && l.phase === "connecting") void catchUp(id, gen);
    }, ms);
  }

  function onStatus(callId: string, status: string) {
    if (callId !== l.callId) return;
    if (status === "active") {
      if (l.role === "caller" && l.phase === "outgoing") void connectAsCaller();
      // Picked up on another of this person's devices (the site, another phone).
      else if (l.role === "callee" && l.phase === "incoming") finish(null);
      return;
    }
    if (OPEN.includes(status)) return;
    if (l.phase === "incoming") return finish(null);
    if (status === "ended") return finish("ended");
    if (status === "failed") return finish("failed");
    finish(l.role === "caller" ? "noAnswer" : null);
  }

  function onRow(row: CallRow) {
    if (!l.me) return;
    if (row.id === l.callId) return onStatus(row.id, row.status);
    if (row.callee_id === l.me && row.status === "ringing" && (l.phase === "idle" || l.phase === "ended")) void ring(row);
  }

  async function ring(row: CallRow) {
    teardown();
    const gen = l.generation;
    l.callId = row.id;
    l.role = "callee";
    setView(() => ({ ...IDLE, phase: "incoming", peer: { id: row.caller_id, name: "", avatarUrl: null } }));
    l.phase = "incoming";
    callAudio.ring();
    later(() => {
      if (current(gen) && l.phase === "incoming") {
        void endOnServer(row.id, "timeout");
        finish(null);
      }
    }, INCOMING_TIMEOUT_MS);
    startHeartbeat(INCOMING_CHECK_MS);
    const { data } = await db().from("profiles").select("display_name, avatar_path").eq("id", row.caller_id).maybeSingle();
    const p = data as { display_name: string; avatar_path: string | null } | null;
    if (current(gen)) patch({ peer: { id: row.caller_id, name: p?.display_name ?? "", avatarUrl: publicUrl("avatars", p?.avatar_path) } });
  }

  async function checkWaiting() {
    if (!l.me || l.phase !== "idle") return;
    const { data } = await db().from("calls").select("*").eq("callee_id", l.me).eq("status", "ringing").order("created_at", { ascending: false }).limit(1);
    const row = (data ?? [])[0] as CallRow | undefined;
    if (!row || l.phase !== "idle") return;
    // The check-in closes a call that rang out long ago instead of ringing again.
    const { data: status } = await db().rpc("call_heartbeat", { p_call_id: row.id });
    if (status === "ringing" && l.phase === "idle") void ring(row);
  }

  function watch(me: string) {
    l.me = me;
    const channel = db()
      .channel(`calls:${me}`)
      .on("postgres_changes", { event: "INSERT", schema: "public", table: "calls", filter: `callee_id=eq.${me}` }, (p) => onRow(p.new as CallRow))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "calls", filter: `callee_id=eq.${me}` }, (p) => onRow(p.new as CallRow))
      .on("postgres_changes", { event: "UPDATE", schema: "public", table: "calls", filter: `caller_id=eq.${me}` }, (p) => onRow(p.new as CallRow))
      .subscribe((status) => {
        if (status === "SUBSCRIBED") void checkWaiting();
      });
    return () => {
      void db().removeChannel(channel);
      if (l.callId) {
        void endOnServer(l.callId, l.phase === "incoming" ? "decline" : "hangup");
        finish(null);
      }
      l.me = null;
    };
  }

  async function openSignals(callId: string, gen: number) {
    await new Promise<void>((resolve) => {
      l.channel = db()
        .channel(`call:${callId}`)
        .on("postgres_changes", { event: "INSERT", schema: "public", table: "call_signals", filter: `call_id=eq.${callId}` }, (p) => onSignal(p.new as SignalRow, gen))
        .subscribe((status) => {
          if (status === "SUBSCRIBED" || status === "CHANNEL_ERROR" || status === "TIMED_OUT") resolve();
        });
      later(resolve, SUBSCRIBE_WAIT_MS);
    });
    if (current(gen)) await catchUp(callId, gen);
  }

  async function catchUp(callId: string, gen: number) {
    const { data } = await db().from("call_signals").select("*").eq("call_id", callId).order("id");
    if (!current(gen)) return;
    for (const row of (data ?? []) as SignalRow[]) onSignal(row, gen);
  }

  function onSignal(row: SignalRow, gen: number) {
    if (!current(gen) || row.sender_id === l.me || l.seen.has(row.id)) return;
    l.seen.add(row.id);
    l.chain = l.chain.then(() => handleSignal(row, gen)).catch(() => undefined);
  }

  async function handleSignal(row: SignalRow, gen: number) {
    const pc = await l.peerWait;
    if (!pc || !current(gen)) return;
    const payload = row.payload;
    if (row.kind === "offer" && l.role === "callee") {
      await pc.setRemoteDescription(new RTCSessionDescription(payload as never));
      await flushCandidates(pc);
      const answer = await pc.createAnswer();
      await pc.setLocalDescription(answer);
      await sendSignal("answer", { type: answer.type, sdp: answer.sdp ?? "" });
    } else if (row.kind === "answer" && l.role === "caller") {
      if (pc.signalingState !== "have-local-offer") return;
      await pc.setRemoteDescription(new RTCSessionDescription(payload as never));
      await flushCandidates(pc);
    } else if (row.kind === "candidate") {
      if (pc.remoteDescription) await pc.addIceCandidate(new RTCIceCandidate(payload as never)).catch(() => undefined);
      else l.pending.push(payload);
    }
  }

  async function flushCandidates(pc: Peer) {
    for (const c of l.pending.splice(0)) await pc.addIceCandidate(new RTCIceCandidate(c as never)).catch(() => undefined);
  }

  async function sendSignal(kind: "offer" | "answer" | "candidate", payload: Record<string, unknown>) {
    if (l.callId) await db().rpc("send_call_signal", { p_call_id: l.callId, p_kind: kind, p_payload: payload });
  }

  /** TURN credentials only for a call this member is on (asked of the site, as on the site). */
  const iceFor = (callId: string) =>
    siteApi<{ servers?: RTCIceServer[] }>("/api/app/call-ice", { call_id: callId }, true).then((r) => (r.servers?.length ? r.servers : [{ urls: "stun:stun.l.google.com:19302" }]));

  async function createPeer(gen: number): Promise<Peer | null> {
    const callId = l.callId;
    if (!callId) return null;
    const servers = await (l.ice ??= iceFor(callId));
    if (!current(gen)) return null;
    const pc = new RTCPeerConnection({ iceServers: servers }) as unknown as Peer;
    l.pc = pc;
    const local = l.local;
    if (local) for (const track of local.getTracks()) pc.addTrack(track, local);
    pc.addEventListener("icecandidate", (e: { candidate: { toJSON?: () => object } | null }) => {
      if (e.candidate && current(gen)) void sendSignal("candidate", (e.candidate.toJSON ? e.candidate.toJSON() : e.candidate) as Record<string, unknown>);
    });
    pc.addEventListener("track", (e: { streams: unknown[] }) => playRemote(e.streams[0] ?? null));
    const onState = () => {
      if (!current(gen)) return;
      const ice = pc.iceConnectionState;
      const state = pc.connectionState;
      if (state === "connected" || ice === "connected" || ice === "completed") connected();
      else if (state === "failed" || ice === "failed") failed(gen);
      else if (state === "disconnected" || ice === "disconnected") disconnected(gen, pc);
    };
    pc.addEventListener("connectionstatechange", onState);
    pc.addEventListener("iceconnectionstatechange", onState);
    l.peerResolve(pc);
    return pc;
  }

  function connected() {
    if (l.phase === "active") return patch({ reconnecting: false });
    l.connectedAt = Date.now();
    callAudio.stopRingback();
    setPhase("active", { connectedAt: l.connectedAt, reconnecting: false });
  }

  function failed(gen: number) {
    if (!current(gen)) return;
    void endOnServer(l.callId, "failed");
    finish("failed");
  }

  function disconnected(gen: number, pc: Peer) {
    patch({ reconnecting: true });
    later(() => {
      if (current(gen) && (pc.connectionState === "disconnected" || pc.iceConnectionState === "disconnected")) failed(gen);
    }, RECONNECT_GRACE_MS);
  }

  function armConnectTimeout(gen: number) {
    later(() => {
      if (current(gen) && l.phase !== "active") failed(gen);
    }, CONNECT_TIMEOUT_MS);
  }

  async function connectAsCaller() {
    if (l.offered) return;
    l.offered = true;
    const gen = l.generation;
    callAudio.stopRingback();
    setPhase("connecting");
    armConnectTimeout(gen);
    const pc = await createPeer(gen);
    if (!pc || !current(gen)) return;
    try {
      const offer = await pc.createOffer({ offerToReceiveAudio: true });
      await pc.setLocalDescription(offer);
      await sendSignal("offer", { type: offer.type, sdp: offer.sdp ?? "" });
    } catch {
      failed(gen);
    }
  }

  async function mic(gen: number): Promise<Stream | null> {
    try {
      const stream = (await getMic()) as unknown as Stream;
      if (!current(gen)) {
        stream.getTracks().forEach((t) => t.stop());
        return null;
      }
      return stream;
    } catch {
      return null;
    }
  }

  async function start(conversationId: string | null, peer: CallPeer) {
    if (!l.me || (l.phase !== "idle" && l.phase !== "ended")) return;
    teardown();
    const gen = l.generation;
    setView(() => ({ ...IDLE, phase: "outgoing", peer }));
    l.phase = "outgoing";
    if (!rtcSupported()) return finish("unsupported");
    const stream = await mic(gen);
    if (!current(gen)) return;
    if (!stream) return finish("micDenied");
    l.local = stream;
    let conversation = conversationId;
    if (!conversation) {
      const { data: opened, error: openError } = await db().rpc("start_direct_conversation", { p_user_id: peer.id });
      if (!current(gen)) return;
      if (openError || !opened) return finish(noteFor(openError?.message ?? ""));
      conversation = String(opened);
    }
    const { data, error } = await db().rpc("start_call", { p_conversation_id: conversation });
    if (!current(gen)) {
      if (data) void endOnServer(String(data), "hangup");
      return;
    }
    if (error || !data) return finish(noteFor(error?.message ?? ""));
    const callId = String(data);
    l.callId = callId;
    l.role = "caller";
    patch({ ringing: true });
    callAudio.start(true);
    l.audioOn = true;
    l.ice = iceFor(callId);
    startHeartbeat(HEARTBEAT_MS);
    later(() => {
      if (current(gen) && l.phase === "outgoing") {
        void endOnServer(callId, "timeout");
        finish("noAnswer");
      }
    }, RING_TIMEOUT_MS);
    void openSignals(callId, gen);
  }

  async function accept() {
    const callId = l.callId;
    if (l.phase !== "incoming" || !callId) return;
    const gen = l.generation;
    callAudio.stopRing();
    setPhase("connecting");
    const stream = await mic(gen);
    if (!current(gen)) return;
    if (!stream) {
      void endOnServer(callId, "decline");
      return finish("micDenied");
    }
    l.local = stream;
    callAudio.start(false);
    l.audioOn = true;
    l.ice = iceFor(callId);
    await openSignals(callId, gen);
    if (!current(gen)) return;
    const { data: status, error } = await db().rpc("answer_call", { p_call_id: callId });
    if (!current(gen)) return;
    if (error || status !== "active") return finish(error ? "error" : null);
    startHeartbeat(HEARTBEAT_MS);
    armConnectTimeout(gen);
    await createPeer(gen);
  }

  return {
    watch,
    start,
    accept: () => void accept(),
    decline: () => {
      void endOnServer(l.callId, "decline");
      finish(null);
    },
    hangUp: () => {
      const talking = l.phase === "active";
      void endOnServer(l.callId, "hangup");
      finish(talking ? "ended" : null);
    },
    toggleMute: () => {
      const track = l.local?.getAudioTracks()[0];
      if (!track) return;
      l.muted = !l.muted;
      track.enabled = !l.muted;
      patch({ muted: l.muted });
    },
    toggleSpeaker: () => {
      l.speaker = !l.speaker;
      callAudio.speaker(l.speaker);
      patch({ speaker: l.speaker });
    },
    setMinimized: (minimized: boolean) => patch({ minimized }),
    dismiss: () => {
      if (l.phase !== "ended") return;
      l.phase = "idle";
      setView(() => IDLE);
    },
  };
}

type Engine = ReturnType<typeof createEngine>;
const CallContext = createContext<{ view: CallView; engine: Engine } | null>(null);

/** Mounted once around the screens, so a call carries on while the member moves between them. */
export function CallProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth();
  const [view, setView] = useState<CallView>(IDLE);
  const engine = useRef<Engine | null>(null);
  engine.current ??= createEngine((fn) => setView(fn));
  const me = session?.user.id ?? null;
  useEffect(() => (me ? engine.current!.watch(me) : undefined), [me]);
  const value = useMemo(() => ({ view, engine: engine.current! }), [view]);
  return <CallContext.Provider value={value}>{children}</CallContext.Provider>;
}

export function useCall() {
  const ctx = useContext(CallContext);
  if (!ctx) throw new Error("useCall outside CallProvider");
  return ctx;
}
