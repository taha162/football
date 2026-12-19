/**
 * The first part of every page address after the locale ("/ar/<section>/…"),
 * one per folder in src/app/[locale] (tests/unit/page-sections.test.ts keeps
 * the two the same). Anything else is a page that doesn't exist: the proxy
 * answers it with a real 404 status, where the streamed page could only say
 * 200 with "noindex" (a soft 404 to search engines).
 */
export const PAGE_SECTIONS: ReadonlySet<string> = new Set([
  "admin",
  "dashboard",
  "forgot-password",
  "friends",
  "legal",
  "manage",
  "matches",
  "messages",
  "mfa",
  "my",
  "notifications",
  "onboarding",
  "opponents",
  "players",
  "profile",
  "recruitment",
  "reset-password",
  "settings",
  "sign-in",
  "sign-up",
  "teams",
  "tournaments",
  "venues",
  "verify-email",
  "verify-whatsapp",
]);

/** Whether `/ar/<section>…` names a section the site has (the home page "/ar" does). */
export function isKnownSection(pathname: string, locales: readonly string[]): boolean {
  const [, locale, section] = pathname.split("/");
  if (!locales.includes(locale)) return true; // not a page address: left to the router
  return !section || PAGE_SECTIONS.has(section);
}
