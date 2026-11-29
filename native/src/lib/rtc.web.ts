/** The browser preview's WebRTC (the browser's own); call audio does nothing special there. */
export const RTCPeerConnection = globalThis.RTCPeerConnection;
export const RTCSessionDescription = globalThis.RTCSessionDescription;
export const RTCIceCandidate = globalThis.RTCIceCandidate;
export const rtcSupported = () => typeof globalThis.RTCPeerConnection === "function" && Boolean(globalThis.navigator?.mediaDevices?.getUserMedia);

export function getMic() {
  return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
}

let audio: HTMLAudioElement | null = null;
export function playRemote(stream: MediaStream | null) {
  audio ??= new Audio();
  audio.srcObject = stream;
  if (stream) void audio.play().catch(() => undefined);
}

export const callAudio = {
  start(_ringback: boolean) {},
  stopRingback() {},
  speaker(_on: boolean) {},
  ring() {},
  stopRing() {},
  stop() {
    playRemote(null);
  },
};
