/**
 * The app's version and its build number (the same rule as the app's
 * lib/core/app_update.dart and its CI): 1.2.3 is build 40010203. Builds
 * from versions are always above the older builds numbered by the minute
 * (about 29 million), so an update notice reaches those phones too.
 */
const BASE = 40_000_000;

export function buildOfVersion(version: string): number | null {
  const m = /^(\d{1,2})\.(\d{1,2})\.(\d{1,2})$/.exec(version.trim());
  if (!m) return null;
  const [major, minor, patch] = m.slice(1).map(Number);
  return BASE + major * 10_000 + minor * 100 + patch;
}

export function versionOfBuild(build: number): string | null {
  if (!Number.isInteger(build) || build < BASE || build >= BASE + 1_000_000) return null;
  const n = build - BASE;
  return `${Math.floor(n / 10_000)}.${Math.floor(n / 100) % 100}.${n % 100}`;
}
