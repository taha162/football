import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

/**
 * public/.well-known/assetlinks.json lets the Android app open the site's
 * links (App Links): Android checks it names the app's package and the
 * SHA-256 of the key the app is signed with (football-flutter's
 * ANDROID_SIGNING_SEED; the build log prints it).
 */
describe("Android App Links", () => {
  const root = process.cwd();
  const links = JSON.parse(
    readFileSync(join(root, "public/.well-known/assetlinks.json"), "utf8"),
  );

  it("hands the site's links to the app the site sends people to", () => {
    const openInApp = readFileSync(
      join(root, "src/components/layout/open-in-app.tsx"),
      "utf8",
    );
    const pkg = /const ANDROID_PACKAGE = "([^"]+)"/.exec(openInApp)?.[1];
    expect(pkg).toBeTruthy();
    expect(links).toEqual([
      {
        relation: ["delegate_permission/common.handle_all_urls"],
        target: {
          namespace: "android_app",
          package_name: pkg,
          sha256_cert_fingerprints: expect.any(Array),
        },
      },
    ]);
  });

  it("names a well-formed SHA-256 for the signing key", () => {
    const prints: string[] = links[0].target.sha256_cert_fingerprints;
    expect(prints.length).toBeGreaterThan(0);
    for (const p of prints)
      expect(p).toMatch(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/);
  });
});
