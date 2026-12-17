"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import type { RealtimeChannel } from "@supabase/supabase-js";
import { getBrowserClient, getRealtimeClient } from "@/lib/supabase/client";

/** Signals close together make one refresh. */
const SETTLE_MS = 1_200;

/**
 * Keeps one page live: the database says "this changed" on the page's topics
 * (migrations 0057 and 0059: `match:<id>`, `venue:<id>`, `team:<id>`,
 * `tournament:<id>`), and the page is read again (router.refresh), unless the
 * person is typing, or the tab is hidden (it catches up when they come back,
 * through LiveRefresh). A signal carries nothing; the page's own queries and
 * their rules decide what is shown.
 */
export function LiveTopics({ userId, topics }: { userId: string; topics: string[] }) {
  const router = useRouter();
  const key = topics.join(",");

  useEffect(() => {
    let settle: ReturnType<typeof setTimeout> | null = null;
    let closed = false;
    const channels: RealtimeChannel[] = [];
    const refresh = () => {
      const el = document.activeElement as HTMLElement | null;
      const typing = el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
      if (document.visibilityState !== "visible" || typing) {
        settle = setTimeout(refresh, 5_000);
        return;
      }
      router.refresh();
    };
    const schedule = () => {
      if (settle) clearTimeout(settle);
      settle = setTimeout(() => {
        settle = null;
        refresh();
      }, SETTLE_MS);
    };
    void getRealtimeClient(userId).then((supabase) => {
      if (closed) return;
      for (const topic of key.split(",").filter(Boolean)) {
        channels.push(supabase.channel(topic, { config: { private: true } }).on("broadcast", { event: "changed" }, schedule).subscribe());
      }
    });
    return () => {
      closed = true;
      if (settle) clearTimeout(settle);
      for (const ch of channels) void getBrowserClient().removeChannel(ch);
    };
  }, [router, userId, key]);

  return null;
}
