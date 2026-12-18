import { createHash } from "node:crypto";
import { logger } from "@/lib/log";

/**
 * Has this password appeared in a known breach of another site? A password
 * reused from a leaked site is the first one attackers try, however long it
 * is. Asked of Have I Been Pwned's Pwned Passwords service by k-anonymity:
 * only the first 5 characters of the password's SHA-1 leave the server, the
 * service answers with every suffix that shares them (padded, so the answer's
 * size says nothing either), and the comparison happens here. Neither the
 * password nor its full hash is ever sent.
 *
 * Fails open: when the service can't be reached in time, the password is not
 * refused for it (signing up must not depend on a third party).
 */
export async function isLeakedPassword(password: string, fetchImpl: typeof fetch = fetch): Promise<boolean> {
  const sha1 = createHash("sha1").update(password, "utf8").digest("hex").toUpperCase();
  const prefix = sha1.slice(0, 5);
  const suffix = sha1.slice(5);
  try {
    const res = await fetchImpl(`https://api.pwnedpasswords.com/range/${prefix}`, {
      headers: { "Add-Padding": "true", "User-Agent": "password-breach-check" },
      signal: AbortSignal.timeout(2500),
      cache: "no-store",
    });
    if (!res.ok) {
      logger.warn("leaked_password_check_unavailable", { status: res.status });
      return false;
    }
    for (const line of (await res.text()).split("\n")) {
      const [hash, count] = line.trim().split(":");
      // Padding lines carry a count of 0.
      if (hash === suffix && Number(count) > 0) return true;
    }
    return false;
  } catch (e) {
    logger.warn("leaked_password_check_unavailable", { message: e instanceof Error ? e.name : "error" });
    return false;
  }
}
