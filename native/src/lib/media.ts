import { Platform } from "react-native";
import * as ImagePicker from "expo-image-picker";
import { manipulateAsync, SaveFormat } from "expo-image-manipulator";
import * as FileSystem from "expo-file-system/legacy";
import { SITE_URL } from "./config";
import { supabase } from "./supabase";

export interface Picked {
  uri: string;
  /** A small copy for lists (the chat's thumbnails), when asked for. */
  thumb?: string;
}

/**
 * A picture from the phone (gallery or camera), made smaller on the phone
 * before it travels, as the site does in the browser: at most `max` pixels on
 * its longer side, JPEG. Null when the member cancels, refuses access, or
 * anything fails — a failure here never closes the app on its own.
 */
export async function pickPicture(source: "library" | "camera", opts: { max: number; thumb?: number; square?: boolean }): Promise<Picked | null> {
  try {
    const ask = source === "camera" ? ImagePicker.requestCameraPermissionsAsync : ImagePicker.requestMediaLibraryPermissionsAsync;
    if (Platform.OS !== "web" && !(await ask()).granted) return null;
    const launch = source === "camera" ? ImagePicker.launchCameraAsync : ImagePicker.launchImageLibraryAsync;
    // `allowsEditing: true` + `aspect: [1,1]` crashed the app on iPhones with HEIC
    // photos. The server crops to a square itself, so the picker just hands back
    // the full picture (also a better experience).
    const result = await launch({ mediaTypes: ["images"], quality: 1 });
    const asset = result.canceled ? null : result.assets?.[0];
    if (!asset?.uri) return null;
    try {
      const longer = Math.max(asset.width || 0, asset.height || 0);
      const resize = (size: number) => (longer > size ? [{ resize: (asset.width ?? 0) >= (asset.height ?? 0) ? { width: size } : { height: size } }] : []);
      const main = await manipulateAsync(asset.uri, resize(opts.max), { compress: 0.82, format: SaveFormat.JPEG });
      const thumb = opts.thumb ? await manipulateAsync(asset.uri, resize(opts.thumb), { compress: 0.7, format: SaveFormat.JPEG }).catch(() => null) : null;
      return { uri: main.uri, thumb: thumb?.uri };
    } catch {
      // Some HEIC pictures refuse the native resize: send the file as it is
      // (iPhones upload HEIC through NSURLSession fine).
      return { uri: asset.uri };
    }
  } catch {
    return null;
  }
}

/** A file to send: its local address, and (for anything but a JPEG picture) its type and name. */
export type UploadFile = string | { uri: string; type: string; name: string } | undefined;

const fileOf = (field: string, f: Exclude<UploadFile, undefined>) =>
  typeof f === "string" ? { uri: f, name: `${field}.jpg`, type: "image/jpeg" } : f;

// iPhone recordings and gallery URIs start with `file://`; some code paths strip
// the prefix. The system uploader wants it there.
const asFileUri = (uri: string) => (uri.startsWith("file://") || /^https?:\/\//.test(uri) ? uri : `file://${uri}`);

/**
 * Sends a form (with a file) to the site's app endpoints, as the signed-in member.
 *
 * On the phone the file goes through the system uploader (expo-file-system:
 * NSURLSession on iPhone, OkHttp on Android), because React Native's own
 * fetch+FormData drops the file on a release build — a picture then failed with
 * "no internet". Only one file travels (a picture's small preview is left out on
 * the phone); everything else rides as text fields. The browser preview keeps
 * fetch+FormData, which works there.
 */
export async function siteUpload<T>(path: string, fields: Record<string, string>, files: Record<string, UploadFile>): Promise<T & { error?: string }> {
  const { data } = await supabase().auth.getSession();
  const headers: Record<string, string> = { Accept: "application/json" };
  if (data.session) headers.Authorization = `Bearer ${data.session.access_token}`;
  const entries = Object.entries(files).filter(([, f]) => f) as [string, Exclude<UploadFile, undefined>][];

  if (Platform.OS !== "web" && entries.length > 0) {
    try {
      const [field, f] = entries[0];
      const file = fileOf(field, f);
      const res = await FileSystem.uploadAsync(`${SITE_URL}${path}`, asFileUri(file.uri), {
        httpMethod: "POST",
        uploadType: FileSystem.FileSystemUploadType.MULTIPART,
        fieldName: field,
        mimeType: file.type,
        parameters: fields,
        headers,
      });
      if (res.status >= 500) return { error: "server" } as T & { error?: string };
      try {
        return JSON.parse(res.body) as T & { error?: string };
      } catch {
        return { error: res.status === 401 ? "not_authenticated" : "generic" } as T & { error?: string };
      }
    } catch {
      return { error: "network" } as T & { error?: string };
    }
  }

  // No file (or the browser preview): fetch with FormData — fine for text-only on the phone, and for files in the browser.
  const form = new FormData();
  for (const [k, v] of Object.entries(fields)) form.append(k, v);
  for (const [k, f] of entries) {
    const file = fileOf(k, f);
    if (Platform.OS === "web") form.append(k, await (await fetch(file.uri)).blob(), file.name);
    else form.append(k, { uri: file.uri, name: file.name, type: file.type } as unknown as Blob);
  }
  try {
    const res = await fetch(`${SITE_URL}${path}`, { method: "POST", headers, body: form });
    return (await res.json()) as T & { error?: string };
  } catch {
    return { error: "network" } as T & { error?: string };
  }
}
