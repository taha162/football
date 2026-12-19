import type { Metadata } from "next";
import { publicEnv } from "@/lib/env";
import shareImage from "@/assets/share-image.png";

/**
 * The picture shown when a page is shared (1200×630, the full logo). Named in
 * every page's metadata: a page that sets its own Open Graph fields replaces
 * the layout's, and a file-convention image (opengraph-image.png) beside the
 * layout would not reach pages that do.
 */
export const SHARE_IMAGE = { url: shareImage.src, width: shareImage.width, height: shareImage.height, alt: "الملعب — Al-Malab: football in Mosul" };

/**
 * What search engines and link previews read for a page: its own title and
 * description, the one address it is known by (canonical), and the same for
 * Open Graph and X, with the site's share picture.
 *
 * `path` is the page's address on the site, with the locale ("/ar/venues/…"),
 * without a query: filters and search terms are the same page.
 */
export function pageMetadata({
  path,
  title,
  description,
  siteName,
  index = true,
}: {
  path: string;
  title: string;
  description: string;
  siteName: string;
  /** false: kept out of search results (links on it are still followed). */
  index?: boolean;
}): Metadata {
  const text = shorten(description);
  const full = `${title} · ${siteName}`;
  return {
    title,
    description: text,
    alternates: { canonical: path },
    openGraph: { type: "website", siteName, locale: "ar_IQ", url: path, title: full, description: text, images: [SHARE_IMAGE] },
    twitter: { card: "summary_large_image", title: full, description: text, images: [SHARE_IMAGE] },
    ...(index ? {} : { robots: { index: false, follow: true } }),
  };
}

/** Pages that are reachable but are not search results (one-off steps, personal pages). */
export const NOINDEX: Metadata["robots"] = { index: false, follow: true };

/**
 * A description fit for a result snippet: one line, at most about 160
 * characters, cut at a word.
 */
export function shorten(text: string, max = 160): string {
  const flat = text.replace(/\s+/g, " ").trim();
  if (flat.length <= max) return flat;
  const cut = flat.slice(0, max - 1);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.6 ? cut.slice(0, space) : cut).replace(/[\s،,.؛:–—-]+$/, "")}…`;
}

/** An absolute address on the site, for structured data. */
export function absoluteUrl(path: string): string {
  return new URL(path, publicEnv.siteUrl).toString();
}

/**
 * Structured data (JSON-LD) as the text of a <script type="application/ld+json">.
 * Names and descriptions come from members, so "<" is escaped: nothing in
 * them can close the script element.
 */
export function jsonLd(data: Record<string, unknown> | Record<string, unknown>[]): string {
  return JSON.stringify(data).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");
}

/** "Area، City" from the joined rows (Arabic names), or null. */
export function placeName(area?: { name_ar: string } | null, city?: { name_ar: string } | null): string | null {
  const parts = [area?.name_ar, city?.name_ar].filter((p): p is string => !!p && p.trim() !== "");
  return parts.length ? parts.join("، ") : null;
}
