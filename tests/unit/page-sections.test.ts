import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { PAGE_SECTIONS, isKnownSection } from "@/lib/page-sections";

describe("page sections", () => {
  it("are exactly the folders under src/app/[locale]", () => {
    const folders = readdirSync(join(process.cwd(), "src/app/[locale]"), { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.name.startsWith("[") && !d.name.startsWith("("))
      .map((d) => d.name)
      .sort();
    expect([...PAGE_SECTIONS].sort()).toEqual(folders);
  });

  it("an unknown section is not a page; the home page and known ones are", () => {
    const ar = ["ar"];
    expect(isKnownSection("/ar", ar)).toBe(true);
    expect(isKnownSection("/ar/", ar)).toBe(true);
    expect(isKnownSection("/ar/venues", ar)).toBe(true);
    expect(isKnownSection("/ar/venues/abc", ar)).toBe(true);
    expect(isKnownSection("/ar/nope-page", ar)).toBe(false);
    expect(isKnownSection("/ar/wp-login.php", ar)).toBe(false);
    // Not under a locale: the router decides (next-intl adds the locale).
    expect(isKnownSection("/venues", ar)).toBe(true);
  });
});
