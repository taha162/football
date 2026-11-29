import { Vibration } from "react-native";

/**
 * The phone's WebRTC (react-native-webrtc) and its call audio
 * (react-native-incall-manager): the earpiece or the loudspeaker, the
 * ringtone, the ringback, and the screen kept on. The browser preview has its
 * own (rtc.web.ts).
 *
 * Both are loaded the first time a call needs them, never as the app opens:
 * a native part that fails to load then costs the calls only ("unsupported"),
 * never the whole app.
 */
type WebRTC = typeof import("react-native-webrtc");
type InCall = typeof import("react-native-incall-manager").default;

let webrtc: WebRTC | null | undefined;
let incall: InCall | null | undefined;

function rtc(): WebRTC | null {
  if (webrtc === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      webrtc = require("react-native-webrtc") as WebRTC;
    } catch {
      webrtc = null;
    }
  }
  return webrtc;
}

function calls(): InCall | null {
  if (incall === undefined) {
    try {
      // eslint-disable-next-line @typescript-eslint/no-require-imports
      incall = (require("react-native-incall-manager") as { default: InCall }).default ?? null;
    } catch {
      incall = null;
    }
  }
  return incall;
}

/** Each a no-op when the native part is missing (the call then fails as "unsupported"). */
const safe = (fn: (m: InCall) => void) => {
  const m = calls();
  if (!m) return;
  try {
    fn(m);
  } catch {
    // The sound route is a nicety; the call goes on.
  }
};

export const rtcSupported = () => typeof rtc()?.RTCPeerConnection === "function";

export const RTCPeerConnection = function (this: unknown, config: object) {
  return new (rtc()!.RTCPeerConnection)(config as never);
} as unknown as WebRTC["RTCPeerConnection"];
export const RTCSessionDescription = function (this: unknown, init: object) {
  return new (rtc()!.RTCSessionDescription)(init as never);
} as unknown as WebRTC["RTCSessionDescription"];
export const RTCIceCandidate = function (this: unknown, init: object) {
  return new (rtc()!.RTCIceCandidate)(init as never);
} as unknown as WebRTC["RTCIceCandidate"];

export async function getMic() {
  const m = rtc();
  if (!m) throw new Error("unsupported");
  return m.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as unknown as boolean, video: false });
}

/** The other person's voice plays by itself on a phone. */
export function playRemote(_stream: unknown) {}

export const callAudio = {
  /** A call is on: the phone's call mode, on the loudspeaker (as the site starts calls), the screen kept on. */
  start(ringback: boolean) {
    safe((m) => {
      m.start({ media: "audio", ...(ringback ? { ringback: "_DEFAULT_" } : {}) });
      m.setKeepScreenOn(true);
      m.setForceSpeakerphoneOn(true);
    });
  },
  stopRingback() {
    safe((m) => m.stopRingback());
  },
  speaker(on: boolean) {
    safe((m) => m.setForceSpeakerphoneOn(on));
  },
  ring() {
    safe((m) => m.startRingtone("_DEFAULT_", [0, 800, 1200], "playback", 55));
    Vibration.vibrate([0, 800, 1200], true);
  },
  stopRing() {
    safe((m) => m.stopRingtone());
    Vibration.cancel();
  },
  stop() {
    safe((m) => {
      m.stopRingtone();
      m.stopRingback();
      m.setKeepScreenOn(false);
      m.stop();
    });
    Vibration.cancel();
  },
};
