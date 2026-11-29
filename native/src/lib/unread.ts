import { useEffect, useSyncExternalStore } from "react";
import { AppState } from "react-native";
import { supabase } from "./supabase";

/**
 * How many messages and notifications wait unread (the site's unread_counts):
 * one copy for the whole app, asked again every minute, when the app comes
 * back to the front, and when a screen says it changed (refreshUnread).
 */
type Counts = { messages: number; notifications: number };
let counts: Counts = { messages: 0, notifications: 0 };
const listeners = new Set<() => void>();
let users = 0;
let timer: ReturnType<typeof setInterval> | null = null;

export async function refreshUnread() {
  const { data } = await supabase().rpc("unread_counts");
  const next = (data ?? {}) as Partial<Counts>;
  const fresh = { messages: Number(next.messages ?? 0), notifications: Number(next.notifications ?? 0) };
  if (fresh.messages === counts.messages && fresh.notifications === counts.notifications) return;
  counts = fresh;
  listeners.forEach((l) => l());
}

export function useUnread(): Counts {
  useEffect(() => {
    users += 1;
    if (users === 1) {
      void refreshUnread();
      timer = setInterval(() => void refreshUnread(), 60_000);
    }
    const sub = AppState.addEventListener("change", (state) => {
      if (state === "active") void refreshUnread();
    });
    return () => {
      sub.remove();
      users -= 1;
      if (users === 0 && timer) {
        clearInterval(timer);
        timer = null;
      }
    };
  }, []);
  return useSyncExternalStore(
    (l) => {
      listeners.add(l);
      return () => listeners.delete(l);
    },
    () => counts,
  );
}
