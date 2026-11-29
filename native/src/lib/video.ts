import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import type { UploadTask } from "expo-file-system/legacy";
import { siteUpload } from "./media";
import { anonKey } from "./supabase";

/** As on the site (src/lib/message-video.ts): mp4, mov or webm, 50 MB at most. */
export const MAX_VIDEO_BYTES = 50 * 1024 * 1024;
const TYPES: Record<string, string> = { mp4: "video/mp4", m4v: "video/mp4", mov: "video/quicktime", webm: "video/webm" };

// Loaded when a video is sent, never as the app opens (a native part that fails to load costs videos only).
// eslint-disable-next-line @typescript-eslint/no-require-imports
const fileSystem = () => require("expo-file-system/legacy") as typeof import("expo-file-system/legacy");
// eslint-disable-next-line @typescript-eslint/no-require-imports
const thumbnails = () => require("expo-video-thumbnails") as typeof import("expo-video-thumbnails");

export interface PickedVideo {
  uri: string;
  type: string;
  size: number | null;
  seconds: number | null;
  /** Its still: a small JPEG made on the phone, as the site makes it in the browser. */
  poster: string | null;
}

/** A video from the phone (gallery or camera). Null when the member cancels or refuses access. */
export async function pickVideo(source: "library" | "camera"): Promise<PickedVideo | { error: string } | null> {
  const ask = source === "camera" ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;
  if (Platform.OS !== "web" && !(await ask()).granted) return null;
  const launch = source === "camera" ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
  const result = await launch({ mediaTypes: ["videos"], quality: 1, videoQuality: ImagePicker.UIImagePickerControllerQualityType.Medium });
  const asset = result.canceled ? null : result.assets[0];
  if (!asset) return null;
  const ext = (asset.fileName ?? asset.uri).split(".").pop()?.toLowerCase() ?? "";
  const type = asset.mimeType && Object.values(TYPES).includes(asset.mimeType) ? asset.mimeType : TYPES[ext];
  if (!type) return { error: "video_type_not_allowed" };
  if (asset.fileSize && asset.fileSize > MAX_VIDEO_BYTES) return { error: "video_too_large" };
  let poster: string | null = null;
  try {
    const still = await thumbnails().getThumbnailAsync(asset.uri, { time: 0, quality: 0.8 });
    const longer = Math.max(still.width, still.height);
    const small = await manipulateAsync(still.uri, longer > 640 ? [{ resize: still.width >= still.height ? { width: 640 } : { height: 640 } }] : [], { compress: 0.7, format: SaveFormat.JPEG });
    poster = small.uri;
  } catch {
    // The still is a nicety: the video goes without it.
  }
  return { uri: asset.uri, type, size: asset.fileSize ?? null, seconds: asset.duration ? Math.max(1, Math.round(asset.duration / 1000)) : null, poster };
}

/**
 * Sends a video as the site does: the site gives a one-time link (and checks
 * the member may send one here), the file goes straight to storage with its
 * progress, then the site checks it and makes it a message. `holder` lets the
 * member cancel the upload.
 */
export async function sendVideo(
  conversationId: string,
  video: PickedVideo,
  body: string,
  onProgress: (share: number) => void,
  holder: { current: UploadTask | null },
): Promise<{ ok?: boolean; error?: string }> {
  const size = video.size ?? (Platform.OS === "web" ? (await (await fetch(video.uri)).blob()).size : 0);
  const start = await siteUpload<{ path?: string; url?: string }>("/api/app/video", { op: "start", conversation_id: conversationId, type: video.type, size: String(size || 1) }, {});
  if (start.error || !start.url || !start.path) return { error: start.error ?? "upload_failed" };
  const headers = { "content-type": video.type, "cache-control": "max-age=31536000", "x-upsert": "false", apikey: anonKey() };
  try {
    if (Platform.OS === "web") {
      const res = await fetch(start.url, { method: "PUT", headers, body: await (await fetch(video.uri)).blob() });
      if (!res.ok) return { error: res.status === 413 ? "video_too_large" : "upload_failed" };
      onProgress(1);
    } else {
      const fs = fileSystem();
      const task = fs.createUploadTask(start.url, video.uri, { httpMethod: "PUT", uploadType: fs.FileSystemUploadType.BINARY_CONTENT, headers }, (p) => {
        if (p.totalBytesExpectedToSend > 0) onProgress(p.totalBytesSent / p.totalBytesExpectedToSend);
      });
      holder.current = task;
      const res = await task.uploadAsync();
      holder.current = null;
      if (!res) return { error: "upload_cancelled" };
      if (res.status < 200 || res.status >= 300) return { error: res.status === 413 ? "video_too_large" : "upload_failed" };
    }
  } catch {
    holder.current = null;
    return { error: "upload_failed" };
  }
  return siteUpload("/api/app/video", { op: "send", conversation_id: conversationId, video_path: start.path, body, ...(video.seconds ? { video_seconds: String(video.seconds) } : {}) }, { poster: video.poster ?? undefined });
}
