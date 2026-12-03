import "react-native-url-polyfill/auto";
import { AppState } from "react-native";
import AsyncStorage from "@react-native-async-storage/async-storage";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { RemoteConfig } from "./config";

/**
 * The database, as the signed-in member: what they may see and do is decided
 * there (row-level security and its functions), exactly as on the site.
 */
let client: SupabaseClient | null = null;
let storageBase = "";
let anon = "";

export function initSupabase(config: RemoteConfig): SupabaseClient {
  if (client) return client;
  storageBase = `${config.supabaseUrl}/storage/v1/object/public`;
  anon = config.supabaseAnonKey;
  client = createClient(config.supabaseUrl, config.supabaseAnonKey, {
    // The phone's AsyncStorage: reliable across launches. We used to put the session
    // in the keychain, but a sideload-signed iPhone build (free Apple ID, re-signed
    // every 7 days) changes keychain access groups each time and lost the session —
    // the member was signed out after opening the app the first time. The browser
    // preview has no secure storage either, so AsyncStorage everywhere.
    auth: { storage: AsyncStorage, persistSession: true, autoRefreshToken: true, detectSessionInUrl: false },
  });
  // Keep the session fresh only while the app is on screen.
  AppState.addEventListener("change", (state) => {
    if (state === "active") client?.auth.startAutoRefresh();
    else client?.auth.stopAutoRefresh();
  });
  return client;
}

/** The public (anon) key, for requests that go straight to storage (a video's one-time upload link). */
export const anonKey = () => anon;

export function supabase(): SupabaseClient {
  if (!client) throw new Error("supabase_not_ready");
  return client;
}

/** Public pictures (members' pictures, group photos): the same addresses as on the site. */
export function publicUrl(bucket: string, path: string | null | undefined): string | null {
  return path ? `${storageBase}/${bucket}/${path}` : null;
}
