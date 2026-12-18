import { createHash } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/log", () => ({ logger: { warn: vi.fn(), info: vi.fn(), error: vi.fn() } }));

const { isLeakedPassword } = await import("@/lib/leaked-password");

/**
 * Refusing passwords known from other sites' breaches (k-anonymity): only
 * the hash's first 5 characters are sent, and an unreachable service never
 * blocks signing up.
 */

const sha1 = (s: string) => createHash("sha1").update(s, "utf8").digest("hex").toUpperCase();

/** A stand-in for the service: answers with the given suffix lines for any prefix. */
function service(lines: string[], status = 200) {
  const calls: string[] = [];
  const fetchImpl = vi.fn(async (url: string, init?: RequestInit) => {
    calls.push(url);
    expect((init?.headers as Record<string, string>)["Add-Padding"]).toBe("true");
    return new Response(lines.join("\r\n"), { status });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, calls };
}

describe("leaked passwords", () => {
  it("sends only the first 5 characters of the hash, and finds a leaked password", async () => {
    const hash = sha1("Baghdad2026");
    const { fetchImpl, calls } = service(["0018A45C4D1DEF81644B54AB7F969B88D65:3", `${hash.slice(5)}:1204`]);
    expect(await isLeakedPassword("Baghdad2026", fetchImpl)).toBe(true);
    expect(calls).toEqual([`https://api.pwnedpasswords.com/range/${hash.slice(0, 5)}`]);
    expect(calls[0]).not.toContain(hash.slice(5));
    expect(calls[0]).not.toContain("Baghdad2026");
  });

  it("accepts a password the service doesn't know, and ignores padding lines", async () => {
    const hash = sha1("Shay-Abu-Hail-Bil-Masaa-77");
    const { fetchImpl } = service(["0018A45C4D1DEF81644B54AB7F969B88D65:2", `${hash.slice(5)}:0`]);
    expect(await isLeakedPassword("Shay-Abu-Hail-Bil-Masaa-77", fetchImpl)).toBe(false);
  });

  it("never blocks when the service fails or is slow", async () => {
    expect(await isLeakedPassword("x", service([], 503).fetchImpl)).toBe(false);
    const broken = vi.fn(async () => {
      throw new Error("network");
    }) as unknown as typeof fetch;
    expect(await isLeakedPassword("x", broken)).toBe(false);
  });
});
