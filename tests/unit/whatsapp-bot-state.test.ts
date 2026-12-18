import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile, mkdir, utimes } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { readConfig } from "../../whatsapp-bot/src/config.mjs";
import { createStateBackup, isLinked, MAX_PACKED, pack, packWithin, readTree, safePath, stateKey, unpack, writeTree } from "../../whatsapp-bot/src/state-backup.mjs";

/**
 * The WhatsApp bot's link to the number kept on the site (for hosts that wipe
 * the disk): encrypted before it leaves, restored only into an empty disk,
 * and never replaced by an unlinked session.
 */

const SECRET = "s".repeat(40);
const LINKED = Buffer.from(JSON.stringify({ me: { id: "9647700000000:1@s.whatsapp.net" } }));
const UNLINKED = Buffer.from(JSON.stringify({ registered: false }));
const dirs: string[] = [];

async function tempDir() {
  const d = await mkdtemp(join(tmpdir(), "bot-state-"));
  dirs.push(d);
  return d;
}

afterEach(async () => {
  await Promise.all(dirs.splice(0).map((d) => rm(d, { recursive: true, force: true })));
});

/** A fake site: keeps what is PUT, serves it on GET. */
function fakeSite(initial: string | null = null) {
  let saved = initial;
  const puts: string[] = [];
  const fetchImpl = vi.fn(async (_url: string, init?: RequestInit) => {
    if (init?.method === "PUT") {
      const data = JSON.parse(String(init.body)).data as string;
      saved = data;
      puts.push(data);
      return new Response(JSON.stringify({ ok: true }), { status: 200 });
    }
    return saved ? new Response(JSON.stringify({ data: saved }), { status: 200 }) : new Response(null, { status: 204 });
  });
  return { fetchImpl: fetchImpl as unknown as typeof fetch, puts, get saved() { return saved; } };
}

const log = () => undefined;

describe("packing", () => {
  it("round-trips files, and only with the same secret", () => {
    const key = stateKey(SECRET);
    const files = { "auth/creds.json": LINKED, "outbox.json": Buffer.from("[]") };
    const blob = pack(files, key);
    expect(blob).not.toContain("whatsapp.net");
    expect(unpack(blob, key)).toEqual(files);
    expect(() => unpack(blob, stateKey("t".repeat(40)))).toThrow();
  });

  it("refuses a copy that was changed", () => {
    const key = stateKey(SECRET);
    const raw = Buffer.from(pack({ "a.json": Buffer.from("1") }, key), "base64");
    raw[raw.length - 1] ^= 1;
    expect(() => unpack(raw.toString("base64"), key)).toThrow();
  });

  it("keeps paths inside the folder", async () => {
    expect(safePath("auth/creds.json")).toBe(true);
    for (const bad of ["../x", "/etc/passwd", "auth/../../x", "a\\b", "", "./a"]) expect(safePath(bad)).toBe(false);
    const dir = await tempDir();
    await writeTree(join(dir, "data"), { "../escape.txt": Buffer.from("x"), "ok/file.txt": Buffer.from("y") });
    await expect(readFile(join(dir, "escape.txt"))).rejects.toThrow();
    expect(String(await readFile(join(dir, "data", "ok", "file.txt")))).toBe("y");
  });

  it("knows a linked session", () => {
    expect(isLinked(LINKED)).toBe(true);
    expect(isLinked(UNLINKED)).toBe(false);
    expect(isLinked(Buffer.from("not json"))).toBe(false);
    expect(isLinked(undefined)).toBe(false);
  });

  it("leaves out old conversation keys first when the copy is too big", () => {
    const key = stateKey(SECRET);
    const now = Date.UTC(2026, 11, 18);
    // Random bytes don't compress: 3.5 MB of them can't fit.
    const big = () => randomBytes(3_500_000);
    const tree = [
      { path: "auth/creds.json", content: LINKED, mtimeMs: now - 60 * 86_400_000 },
      { path: "auth/session-old.json", content: big(), mtimeMs: now - 40 * 86_400_000 },
      { path: "auth/session-new.json", content: Buffer.from("{}"), mtimeMs: now },
    ];
    const packed = packWithin(tree, key, now);
    expect(packed).not.toBeNull();
    expect(packed!.blob.length).toBeLessThanOrEqual(MAX_PACKED);
    expect(packed!.left).toBe(1);
    expect(Object.keys(unpack(packed!.blob, key)).sort()).toEqual(["auth/creds.json", "auth/session-new.json"]);
  });

  it("keeps everything while it fits", () => {
    const key = stateKey(SECRET);
    const now = Date.UTC(2026, 11, 18);
    const tree = [
      { path: "auth/creds.json", content: LINKED, mtimeMs: now },
      { path: "auth/session-old.json", content: Buffer.from("{}"), mtimeMs: now - 400 * 86_400_000 },
    ];
    const packed = packWithin(tree, key, now);
    expect(packed!.left).toBe(0);
    expect(Object.keys(unpack(packed!.blob, key))).toHaveLength(2);
  });
});

describe("saving and restoring", () => {
  it("fills an empty disk from the site, then saves only what changed", async () => {
    const source = await tempDir();
    await mkdir(join(source, "auth"), { recursive: true });
    await writeFile(join(source, "auth", "creds.json"), LINKED);
    await writeFile(join(source, "outbox.json"), "[1]");
    const site = fakeSite();
    const first = createStateBackup({ dataDir: source, siteUrl: "https://site.example", secret: SECRET, log, fetchImpl: site.fetchImpl });
    await first.flush();
    await first.flush();
    expect(site.puts).toHaveLength(1);
    await writeFile(join(source, "outbox.json"), "[1,2]");
    await first.flush();
    expect(site.puts).toHaveLength(2);

    // A new machine with an empty disk.
    const fresh = await tempDir();
    const second = createStateBackup({ dataDir: fresh, siteUrl: "https://site.example", secret: SECRET, log, fetchImpl: site.fetchImpl });
    expect(await second.restore()).toBe("restored");
    expect(String(await readFile(join(fresh, "outbox.json")))).toBe("[1,2]");
    expect(isLinked(await readFile(join(fresh, "auth", "creds.json")))).toBe(true);
  });

  it("never replaces the saved copy with an unlinked session", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "auth"), { recursive: true });
    await writeFile(join(dir, "auth", "creds.json"), UNLINKED);
    const site = fakeSite("previous");
    const backup = createStateBackup({ dataDir: dir, siteUrl: "https://site.example", secret: SECRET, log, fetchImpl: site.fetchImpl });
    await backup.flush();
    expect(site.puts).toHaveLength(0);
    expect(site.saved).toBe("previous");
  });

  it("keeps a disk that already holds a linked session", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "auth"), { recursive: true });
    await writeFile(join(dir, "auth", "creds.json"), LINKED);
    const site = fakeSite();
    const backup = createStateBackup({ dataDir: dir, siteUrl: "https://site.example", secret: SECRET, log, fetchImpl: site.fetchImpl });
    expect(await backup.restore()).toBe("kept");
    expect(site.fetchImpl).not.toHaveBeenCalled();
  });

  it("says when there is nothing saved yet, and gives up on a copy it can't read", async () => {
    const empty = createStateBackup({ dataDir: await tempDir(), siteUrl: "https://site.example", secret: SECRET, log, fetchImpl: fakeSite().fetchImpl });
    expect(await empty.restore()).toBe("none");
    const foreign = pack({ "auth/creds.json": LINKED }, stateKey("t".repeat(40)));
    const other = createStateBackup({ dataDir: await tempDir(), siteUrl: "https://site.example", secret: SECRET, log, fetchImpl: fakeSite(foreign).fetchImpl });
    expect(await other.restore()).toBe("failed");
  });

  it("reads files with their age", async () => {
    const dir = await tempDir();
    await mkdir(join(dir, "auth"), { recursive: true });
    await writeFile(join(dir, "auth", "creds.json"), LINKED);
    const when = new Date(Date.UTC(2026, 0, 1));
    await utimes(join(dir, "auth", "creds.json"), when, when);
    const tree = await readTree(dir);
    expect(tree.map((f) => f.path)).toEqual(["auth/creds.json"]);
    expect(Math.round(tree[0].mtimeMs)).toBe(when.getTime());
  });
});

describe("settings", () => {
  const base = { WHATSAPP_BOT_SECRET: SECRET, SITE_URL: "https://al-malab.vercel.app" };

  it("keeps the link on the site only when asked", () => {
    expect(readConfig(base).config.stateOnSite).toBe(false);
    expect(readConfig({ ...base, STATE_ON_SITE: "true" }).config.stateOnSite).toBe(true);
  });

  it("finds its own public address for staying awake", () => {
    expect(readConfig(base).config.keepAwakeUrl).toBeNull();
    expect(readConfig({ ...base, RENDER_EXTERNAL_URL: "https://bot.onrender.com" }).config.keepAwakeUrl).toBe("https://bot.onrender.com");
    expect(readConfig({ ...base, RENDER_EXTERNAL_HOSTNAME: "bot.onrender.com" }).config.keepAwakeUrl).toBe("https://bot.onrender.com");
    const bad = readConfig({ ...base, KEEP_AWAKE_URL: "http://bot.example" });
    expect(bad.config.keepAwakeUrl).toBeNull();
    expect(bad.problems.some((p) => p.includes("KEEP_AWAKE_URL"))).toBe(true);
  });
});
