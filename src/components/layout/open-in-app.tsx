"use client";

import { useEffect, useState } from "react";
import { useTranslations } from "next-intl";

/** The pages members share from the app: a venue, a match, a tournament. */
const SHARED = /^\/(ar|en)\/(venues|matches|tournaments)\/[0-9a-f-]{36}\/?$/i;

/** The Android app's id (the Flutter app's applicationId). */
const ANDROID_PACKAGE = "com.almalab.flutter";

/** Set once a tap on the button opened the app on this iPhone. */
const OPENED_KEY = "malaab.app";

/**
 * A shared venue, match or tournament opens in the phone app when it is
 * installed.
 *
 * - Android: the link goes straight to the app; without it, Chrome comes back
 *   to this page (`?web=1`).
 * - iPhone: a button opens the app. Safari can't tell whether the app is
 *   there, so a link opens it by itself only once a tap has opened it before.
 *
 * Only a link that arrives from outside (a chat, another site) is sent on;
 * moving around the site stays on the site. The app checks the path again
 * and opens only its own known screens.
 */
export function OpenInApp() {
  const t = useTranslations("common");
  const [link, setLink] = useState<string | null>(null);

  useEffect(() => {
    const { pathname, search, href, origin } = window.location;
    if (!SHARED.test(pathname) || new URLSearchParams(search).has("web")) return;
    // A match's invite link keeps its code: the app accepts it (migration 0058).
    const invite = new URLSearchParams(search).get("invite");
    const path = pathname.replace(/^\/(ar|en)(?=\/)/, "") + (invite && /^[0-9a-f]{32}$/.test(invite) ? `?invite=${invite}` : "");
    const to = encodeURIComponent(path);
    let outside = true;
    try {
      outside = !document.referrer || new URL(document.referrer).origin !== origin;
    } catch {}
    const ua = navigator.userAgent;
    let next: string | null = null;
    if (/Android/i.test(ua)) {
      const back = new URL(href);
      back.searchParams.set("web", "1");
      next = `intent://open?to=${to}&homeWidget#Intent;scheme=almalab;package=${ANDROID_PACKAGE};S.browser_fallback_url=${encodeURIComponent(back.toString())};end`;
      if (outside) window.location.replace(next);
    } else if (/iPhone|iPad|iPod/i.test(ua)) {
      next = `almalab://open?to=${to}&homeWidget`;
      let opened = false;
      try {
        opened = window.localStorage.getItem(OPENED_KEY) === "1";
      } catch {}
      if (outside && opened) window.location.href = next;
    }
    // Shown after the first paint: what the server drew can't know the phone.
    const frame = requestAnimationFrame(() => setLink(next));
    return () => cancelAnimationFrame(frame);
  }, []);

  if (!link) return null;

  /** The app opened if the page went to the background right after the tap. */
  const remember = () => {
    const onHide = () => {
      if (document.visibilityState === "hidden") {
        try {
          window.localStorage.setItem(OPENED_KEY, "1");
        } catch {}
      }
    };
    document.addEventListener("visibilitychange", onHide, { once: true });
    window.setTimeout(() => document.removeEventListener("visibilitychange", onHide), 2_500);
  };

  return (
    <a
      href={link}
      onClick={remember}
      className="fixed inset-x-4 bottom-24 z-40 mx-auto flex max-w-sm items-center justify-center rounded-full bg-accent px-5 py-3 text-base font-bold text-accent-ink shadow-lg lg:hidden"
    >
      {t("openInApp")}
    </a>
  );
}
