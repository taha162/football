import { Vibration } from "react-native";
import InCallManager from "react-native-incall-manager";
import { mediaDevices, RTCIceCandidate, RTCPeerConnection, RTCSessionDescription } from "react-native-webrtc";

/**
 * The phone's WebRTC (react-native-webrtc) and its call audio
 * (react-native-incall-manager): the earpiece or the loudspeaker, the
 * ringtone, the ringback, and the screen kept on. The browser preview has its
 * own (rtc.web.ts).
 */
export { RTCIceCandidate, RTCPeerConnection, RTCSessionDescription };
export const rtcSupported = () => typeof RTCPeerConnection === "function";

export async function getMic() {
  return mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } as unknown as boolean, video: false });
}

/** The other person's voice plays by itself on a phone. */
export function playRemote(_stream: unknown) {}

export const callAudio = {
  /** A call is on: the phone's call mode, on the loudspeaker (as the site starts calls), the screen kept on. */
  start(ringback: boolean) {
    InCallManager.start({ media: "audio", ...(ringback ? { ringback: "_DEFAULT_" } : {}) });
    InCallManager.setKeepScreenOn(true);
    InCallManager.setForceSpeakerphoneOn(true);
  },
  stopRingback() {
    InCallManager.stopRingback();
  },
  speaker(on: boolean) {
    InCallManager.setForceSpeakerphoneOn(on);
  },
  ring() {
    InCallManager.startRingtone("_DEFAULT_", [0, 800, 1200], "playback", 55);
    Vibration.vibrate([0, 800, 1200], true);
  },
  stopRing() {
    InCallManager.stopRingtone();
    Vibration.cancel();
  },
  stop() {
    InCallManager.stopRingtone();
    InCallManager.stopRingback();
    Vibration.cancel();
    InCallManager.setKeepScreenOn(false);
    InCallManager.stop();
  },
};
