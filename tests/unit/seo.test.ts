import { describe, expect, it } from "vitest";
import { jsonLd, pageMetadata, placeName, shorten } from "@/lib/seo";

describe("page metadata", () => {
  it("names the one address of the page, its own description and the share picture", () => {
    const m = pageMetadata({ path: "/ar/venues/abc", title: "ملعب الأندلس", description: "وصف الملعب", siteName: "الملعب" });
    expect(m.title).toBe("ملعب الأندلس");
    expect(m.description).toBe("وصف الملعب");
    expect(m.alternates?.canonical).toBe("/ar/venues/abc");
    expect(m.openGraph).toMatchObject({ url: "/ar/venues/abc", title: "ملعب الأندلس · الملعب", description: "وصف الملعب", locale: "ar_IQ" });
    expect((m.openGraph?.images as unknown[]).length).toBe(1);
    expect(m.twitter).toMatchObject({ card: "summary_large_image", title: "ملعب الأندلس · الملعب" });
    expect(m.robots).toBeUndefined();
  });

  it("a page kept out of results says noindex, follow", () => {
    expect(pageMetadata({ path: "/ar/x", title: "x", description: "y", siteName: "s", index: false }).robots).toEqual({ index: false, follow: true });
  });

  it("descriptions are one line of at most 160 characters, cut at a word", () => {
    const long = "كلمة ".repeat(80);
    const out = shorten(long);
    expect(out.length).toBeLessThanOrEqual(160);
    expect(out.endsWith("…")).toBe(true);
    expect(out).not.toMatch(/\s…$/);
    expect(shorten("  سطر\nثانٍ  ")).toBe("سطر ثانٍ");
  });
});

describe("structured data", () => {
  it("a member's text can't close the script element", () => {
    const out = jsonLd({ "@type": "SportsActivityLocation", name: "</script><script>alert(1)</script>" });
    expect(out).not.toContain("</script>");
    expect(out).not.toContain("<");
    expect(JSON.parse(out).name).toBe("</script><script>alert(1)</script>");
  });

  it("the place reads area, then city", () => {
    expect(placeName({ name_ar: "الزهور" }, { name_ar: "الموصل" })).toBe("الزهور، الموصل");
    expect(placeName(null, { name_ar: "الموصل" })).toBe("الموصل");
    expect(placeName(null, null)).toBeNull();
  });
});
