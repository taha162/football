import { describe, expect, it } from "vitest";
import { buildOfVersion, versionOfBuild } from "@/lib/app-version";
import { notificationHref } from "@/lib/notifications";

describe("the app's version and its build number (as the app and its CI count it)", () => {
  it("1.2.3 is build 40010203, and back", () => {
    expect(buildOfVersion("1.0.0")).toBe(40_010_000);
    expect(buildOfVersion("1.0.1")).toBe(40_010_001);
    expect(buildOfVersion(" 2.10.7 ")).toBe(40_021_007);
    expect(versionOfBuild(40_010_001)).toBe("1.0.1");
    expect(versionOfBuild(40_021_007)).toBe("2.10.7");
  });

  it("is always above the older builds numbered by the minute", () => {
    expect(buildOfVersion("0.0.1")!).toBeGreaterThan(29_999_999);
    expect(versionOfBuild(29_950_000)).toBeNull();
  });

  it("takes nothing else for a version", () => {
    for (const v of ["1.0", "1.0.0.0", "v1.0.0", "1.0.100", "", "1.a.0"]) expect(buildOfVersion(v)).toBeNull();
  });
});

describe("a notification from the admins to everyone opens their link", () => {
  it("a page of the site or a web address; anything else, the notifications", () => {
    expect(notificationHref("broadcast", { link: "/tournaments" })).toBe("/tournaments");
    expect(notificationHref("broadcast", { link: "https://example.com/winter" })).toBe("https://example.com/winter");
    expect(notificationHref("broadcast", {})).toBe("/notifications");
    expect(notificationHref("broadcast", { link: "javascript:alert(1)" })).toBe("/notifications");
    expect(notificationHref("broadcast", { link: "//evil.example" })).toBe("/notifications");
    // A match id in the payload doesn't take over the admins' link.
    expect(notificationHref("broadcast", { link: "/venues", match_id: "x" })).toBe("/venues");
  });
});
