import { publicEnv } from "@/lib/env";
import { cleanImage } from "@/lib/image-clean";

export type Bucket = "avatars" | "team-logos" | "venue-images" | "promo-images" | "group-photos" | "home-banners" | "broadcasts";

/** Under the 4.5 MB the host (Vercel) accepts in one request; pictures are made smaller in the browser first (src/lib/shrink-image.ts). */
export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;

export function publicStorageUrl(bucket: Bucket, path: string | null | undefined): string | null {
  if (!path || !publicEnv.supabaseUrl) return null;
  return `${publicEnv.supabaseUrl}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

/**
 * True when a just-uploaded object is actually served from its public URL.
 * That fails when the bucket is not public: the upload succeeds, but every
 * page would show a broken picture. Callers undo the upload instead.
 */
export async function isPubliclyServed(bucket: Bucket, path: string): Promise<boolean> {
  const url = publicStorageUrl(bucket, path);
  if (!url) return false;
  try {
    return (await fetch(url, { method: "HEAD", cache: "no-store" })).ok;
  } catch {
    return false;
  }
}

const SIGNATURES: { mime: string; ext: string; test: (b: Uint8Array) => boolean }[] = [
  { mime: "image/jpeg", ext: "jpg", test: (b) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff },
  { mime: "image/png", ext: "png", test: (b) => [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((v, i) => b[i] === v) },
  {
    mime: "image/webp",
    ext: "webp",
    test: (b) => String.fromCharCode(...b.slice(0, 4)) === "RIFF" && String.fromCharCode(...b.slice(8, 12)) === "WEBP",
  },
];

/**
 * Validates an uploaded image by size and magic bytes (the declared MIME type
 * and file name are not trusted). Returns the detected type or an error code.
 */
export async function inspectImage(file: File): Promise<{ ok: true; mime: string; ext: string; bytes: Uint8Array } | { ok: false; error: string }> {
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "file_missing" };
  if (file.size > MAX_IMAGE_BYTES) return { ok: false, error: "file_too_large" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const match = SIGNATURES.find((s) => s.test(bytes));
  if (!match) return { ok: false, error: "file_type_not_allowed" };
  // Stored without where it was taken (GPS) or anything hidden after the picture.
  return { ok: true, mime: match.mime, ext: match.ext, bytes: cleanImage(bytes, match.mime) };
}

export const MAX_VOICE_BYTES = 4 * 1024 * 1024;

/** What browsers record voice in: WebM or Ogg (Opus), or MP4 (AAC/Opus, Safari). */
const AUDIO_SIGNATURES: { mime: string; ext: string; test: (b: Uint8Array) => boolean }[] = [
  { mime: "audio/webm", ext: "webm", test: (b) => b[0] === 0x1a && b[1] === 0x45 && b[2] === 0xdf && b[3] === 0xa3 },
  { mime: "audio/ogg", ext: "ogg", test: (b) => String.fromCharCode(...b.slice(0, 4)) === "OggS" },
  { mime: "audio/mp4", ext: "m4a", test: (b) => String.fromCharCode(...b.slice(4, 8)) === "ftyp" },
];

/** As inspectImage, for a recorded voice note. */
export async function inspectAudio(file: File): Promise<{ ok: true; mime: string; ext: string; bytes: Uint8Array } | { ok: false; error: string }> {
  if (!(file instanceof File) || file.size === 0) return { ok: false, error: "file_missing" };
  if (file.size > MAX_VOICE_BYTES) return { ok: false, error: "file_too_large" };
  const bytes = new Uint8Array(await file.arrayBuffer());
  const match = AUDIO_SIGNATURES.find((s) => s.test(bytes));
  if (!match) return { ok: false, error: "file_type_not_allowed" };
  return { ok: true, mime: match.mime, ext: match.ext, bytes };
}

/**
 * Cache-Control for uploads: a year. Every upload gets a new random name
 * (randomFileName), so a stored address never changes content and a new picture
 * is a new address: nothing can be served stale.
 */
export const UPLOAD_CACHE_SECONDS = "31536000";

export function randomFileName(ext: string): string {
  return `${crypto.randomUUID()}.${ext}`;
}
