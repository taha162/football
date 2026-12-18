import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes } from "node:crypto";
import { mkdir, readdir, readFile, stat, writeFile } from "node:fs/promises";
import { dirname, join, relative, resolve, sep } from "node:path";
import { gunzipSync, gzipSync } from "node:zlib";

/**
 * The link to the number and the outgoing queue, kept on the site as well as
 * on disk: for hosts whose disk is wiped at every restart (Render's free
 * plan). Everything under DATA_DIR is packed, compressed and encrypted here
 * with a key derived from WHATSAPP_BOT_SECRET, so the site and its database
 * only ever hold ciphertext; then it is sent to /api/whatsapp/state, at most
 * every [everyMs] and only when something changed, and once more when the bot
 * stops. At start, an empty disk is filled from the site's copy.
 *
 * Only a linked session is ever sent: a bot that starts unlinked (the site
 * unreachable at that moment) never overwrites the good copy with a blank one.
 */

const VERSION = 1;
/** What the site accepts (Vercel takes request bodies up to 4.5 MB). */
export const MAX_PACKED = 4_000_000;
/** Conversations' keys older than this are left out first when the copy grows too big. */
const RECENT_DAYS = [Infinity, 30, 7, 1, 0];
const DAY = 86_400_000;

/** @param {string} secret */
export function stateKey(secret) {
  return Buffer.from(hkdfSync("sha256", secret, "almalab-whatsapp-bot", "state-v1", 32));
}

/**
 * @param {Record<string, Buffer>} files path (relative, "/"-separated) → content
 * @param {Buffer} key
 * @returns {string} base64
 */
export function pack(files, key) {
  const body = { v: VERSION, files: Object.fromEntries(Object.entries(files).map(([p, b]) => [p, b.toString("base64")])) };
  const plain = gzipSync(Buffer.from(JSON.stringify(body)), { level: 9 });
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv, { authTagLength: 16 });
  const sealed = Buffer.concat([cipher.update(plain), cipher.final()]);
  return Buffer.concat([Buffer.from([VERSION]), iv, cipher.getAuthTag(), sealed]).toString("base64");
}

/**
 * @param {string} blob base64 from [pack]
 * @param {Buffer} key
 * @returns {Record<string, Buffer>} throws when the copy was not made with this key, or was changed
 */
export function unpack(blob, key) {
  const raw = Buffer.from(blob, "base64");
  if (raw.length < 1 + 12 + 16 || raw[0] !== VERSION) throw new Error("unknown_format");
  // The tag length is fixed: a shorter tag would be easier to forge.
  const decipher = createDecipheriv("aes-256-gcm", key, raw.subarray(1, 13), { authTagLength: 16 });
  decipher.setAuthTag(raw.subarray(13, 29));
  const plain = Buffer.concat([decipher.update(raw.subarray(29)), decipher.final()]);
  const body = JSON.parse(gunzipSync(plain).toString("utf8"));
  if (body?.v !== VERSION || typeof body.files !== "object" || body.files === null) throw new Error("unknown_format");
  /** @type {Record<string, Buffer>} */
  const files = {};
  for (const [p, b64] of Object.entries(body.files)) {
    if (typeof b64 === "string" && safePath(p)) files[p] = Buffer.from(b64, "base64");
  }
  return files;
}

/** A relative path that stays inside the folder ("auth/creds.json", never "../x" or "/x"). @param {string} p */
export function safePath(p) {
  return typeof p === "string" && p.length > 0 && p.length < 300 && !p.startsWith("/") && !p.includes("\\") && p.split("/").every((part) => part !== "" && part !== "." && part !== "..");
}

/** Keys of one conversation (they come back by themselves if lost: WhatsApp asks again). @param {string} p */
const isConversationKey = (p) => /(^|\/)(session|sender-key)-/.test(p);

/**
 * Every file under [dir], with its age.
 * @param {string} dir
 * @returns {Promise<Array<{ path: string, content: Buffer, mtimeMs: number }>>}
 */
export async function readTree(dir) {
  /** @type {Array<{ path: string, content: Buffer, mtimeMs: number }>} */
  const out = [];
  async function walk(/** @type {string} */ at) {
    let entries;
    try {
      entries = await readdir(at, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      const full = join(at, e.name);
      if (e.isDirectory()) await walk(full);
      else if (e.isFile() && !e.name.endsWith(".tmp")) {
        const [content, info] = await Promise.all([readFile(full), stat(full)]);
        out.push({ path: relative(dir, full).split(sep).join("/"), content, mtimeMs: info.mtimeMs });
      }
    }
  }
  await walk(dir);
  return out.sort((a, b) => (a.path < b.path ? -1 : 1));
}

/**
 * Writes [files] under [dir] (paths checked again: nothing lands outside it).
 * @param {string} dir
 * @param {Record<string, Buffer>} files
 */
export async function writeTree(dir, files) {
  const root = resolve(dir);
  for (const [p, content] of Object.entries(files)) {
    if (!safePath(p)) continue;
    const target = resolve(root, p);
    if (!target.startsWith(root + sep)) continue;
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content);
  }
}

/** Linked to a number: the session's credentials name it. @param {Buffer | undefined} creds */
export function isLinked(creds) {
  if (!creds) return false;
  try {
    return typeof JSON.parse(creds.toString("utf8"))?.me?.id === "string";
  } catch {
    return false;
  }
}

/**
 * The copy to send: everything, unless it is too big; then the keys of
 * conversations not heard from lately are left out, oldest first.
 * @param {Array<{ path: string, content: Buffer, mtimeMs: number }>} tree
 * @param {Buffer} key
 * @param {number} now
 * @returns {{ blob: string, digest: string, left: number } | null} null when even the essentials don't fit
 */
export function packWithin(tree, key, now) {
  for (const days of RECENT_DAYS) {
    const chosen = tree.filter((f) => !isConversationKey(f.path) || now - f.mtimeMs <= days * DAY);
    const files = Object.fromEntries(chosen.map((f) => [f.path, f.content]));
    const blob = pack(files, key);
    if (blob.length <= MAX_PACKED) {
      const digest = createHash("sha256");
      for (const f of chosen) digest.update(f.path).update("\0").update(f.content).update("\0");
      return { blob, digest: digest.digest("hex"), left: tree.length - chosen.length };
    }
  }
  return null;
}

/**
 * @param {{
 *   dataDir: string, siteUrl: string, secret: string,
 *   log: (event: string, meta?: Record<string, unknown>) => void,
 *   fetchImpl?: typeof fetch, everyMs?: number, now?: () => number,
 * }} deps
 */
export function createStateBackup({ dataDir, siteUrl, secret, log, fetchImpl = fetch, everyMs = 30_000, now = Date.now }) {
  const key = stateKey(secret);
  const url = `${siteUrl}/api/whatsapp/state`;
  const headers = { authorization: `Bearer ${secret}` };
  /** @type {string | null} */
  let lastDigest = null;
  /** @type {Promise<void> | null} */
  let running = null;
  /** @type {ReturnType<typeof setInterval> | null} */
  let timer = null;

  /**
   * Fills an empty disk from the site's copy. A disk that already holds a
   * session (a server with its own storage) is kept as it is.
   * @returns {Promise<"kept" | "restored" | "none" | "failed">}
   */
  async function restore() {
    const existing = await readFile(join(dataDir, "auth", "creds.json")).catch(() => undefined);
    if (existing && isLinked(existing)) return "kept";
    for (let attempt = 1; attempt <= 5; attempt++) {
      try {
        const res = await fetchImpl(url, { headers, signal: AbortSignal.timeout(15_000) });
        if (res.status === 204 || res.status === 404) return "none";
        if (!res.ok) throw new Error(`status_${res.status}`);
        const body = /** @type {{ data?: string }} */ (await res.json());
        if (typeof body.data !== "string") return "none";
        const files = unpack(body.data, key);
        await writeTree(dataDir, files);
        lastDigest = null;
        log("state_restored", { files: Object.keys(files).length });
        return "restored";
      } catch (e) {
        const message = String(/** @type {any} */ (e)?.message ?? e).slice(0, 80);
        // A copy made with another secret can't be read: start fresh (a new QR code) rather than loop.
        if (/unknown_format|unable to authenticate|Unexpected token|JSON|incorrect header/i.test(message)) {
          log("state_unreadable", { message });
          return "failed";
        }
        log("state_restore_retry", { attempt, message });
        await new Promise((r) => setTimeout(r, Math.min(30_000, 2_000 * 2 ** attempt)));
      }
    }
    return "failed";
  }

  /** Sends the copy when it changed (and the bot is linked). Never throws. */
  function flush() {
    running ??= (async () => {
      try {
        const tree = await readTree(dataDir);
        if (!isLinked(tree.find((f) => f.path === "auth/creds.json")?.content)) return;
        const packed = packWithin(tree, key, now());
        if (!packed) {
          log("state_too_big", { files: tree.length });
          return;
        }
        if (packed.digest === lastDigest) return;
        const res = await fetchImpl(url, {
          method: "PUT",
          headers: { ...headers, "content-type": "application/json" },
          body: JSON.stringify({ data: packed.blob }),
          signal: AbortSignal.timeout(20_000),
        });
        if (!res.ok) {
          log("state_save_failed", { status: res.status });
          return;
        }
        lastDigest = packed.digest;
        if (packed.left > 0) log("state_saved_partly", { left: packed.left });
      } catch (e) {
        log("state_save_failed", { message: String(/** @type {any} */ (e)?.message ?? e).slice(0, 80) });
      } finally {
        running = null;
      }
    })();
    return running;
  }

  return {
    restore,
    flush,
    start() {
      timer ??= setInterval(() => void flush(), everyMs);
      timer.unref?.();
    },
    async stop() {
      if (timer) clearInterval(timer);
      timer = null;
      await flush();
    },
  };
}
