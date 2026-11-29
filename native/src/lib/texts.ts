import texts from "./site-texts.json";

type Tree = { [key: string]: string | Tree };
type Args = Record<string, string | number | boolean | null | undefined>;

/**
 * Arabic's plural forms (CLDR): zero, one, two, few (3–10), many (11–99),
 * other. Written out because Hermes, the app's engine on phones, has no
 * Intl.PluralRules: calling it there closed the app as it opened.
 */
export function arabicPlural(n: number): "zero" | "one" | "two" | "few" | "many" | "other" {
  if (!Number.isInteger(n)) return "other";
  const r = Math.abs(n) % 100;
  if (n === 0) return "zero";
  if (n === 1) return "one";
  if (n === 2) return "two";
  if (r >= 3 && r <= 10) return "few";
  if (r >= 11 && r <= 99) return "many";
  return "other";
}
const plural = { select: arabicPlural };

/** The text inside the braces that open at `start` (nested braces kept). */
function block(src: string, start: number): [string, number] {
  let depth = 0;
  for (let i = start; i < src.length; i++) {
    if (src[i] === "{") depth++;
    else if (src[i] === "}" && --depth === 0) return [src.slice(start + 1, i), i + 1];
  }
  return [src.slice(start + 1), src.length];
}

/** "zero {…} one {…} other {…}" → its cases. */
function cases(src: string): Map<string, string> {
  const out = new Map<string, string>();
  let i = 0;
  while (i < src.length) {
    const m = /\s*([=\w]+)\s*/y;
    m.lastIndex = i;
    const k = m.exec(src);
    if (!k || src[m.lastIndex] !== "{") break;
    const [body, end] = block(src, m.lastIndex);
    out.set(k[1], body);
    i = end;
  }
  return out;
}

/**
 * Fills a site text the way the site does (ICU messages): {name}, and
 * {count, plural, …} with Arabic's six forms and #, and {x, select, …}.
 * Rich-text tags (<b>…</b>) become plain text.
 */
export function format(text: string, args: Args = {}): string {
  let out = "";
  let i = 0;
  while (i < text.length) {
    const open = text.indexOf("{", i);
    if (open === -1) {
      out += text.slice(i);
      break;
    }
    out += text.slice(i, open);
    const [inner, end] = block(text, open);
    i = end;
    const comma = inner.indexOf(",");
    if (comma === -1) {
      const key = inner.trim();
      out += key in args && args[key] != null ? String(args[key]) : `{${key}}`;
      continue;
    }
    const key = inner.slice(0, comma).trim();
    const rest = inner.slice(comma + 1);
    const kindEnd = rest.indexOf(",");
    const kind = rest.slice(0, kindEnd).trim();
    const options = cases(rest.slice(kindEnd + 1));
    const value = args[key];
    if (kind === "plural") {
      const n = Number(value ?? 0);
      const chosen = options.get(`=${n}`) ?? options.get(plural.select(n)) ?? options.get(n === 0 ? "zero" : "") ?? options.get("other") ?? "";
      out += format(chosen.replace(/#/g, String(n)), args);
    } else {
      const word = value === true ? "yes" : value === false ? "no" : String(value ?? "");
      out += format(options.get(word) ?? options.get("other") ?? "", args);
    }
  }
  return out.replace(/<\/?[a-z]+>/g, "");
}

/**
 * One of the site's Arabic texts (scripts/sync-texts.mjs), by its path
 * ("matchDetail.join"), filled in as the site would.
 */
export function st(path: string, args: Args = {}): string {
  let node: string | Tree | undefined = texts as unknown as Tree;
  for (const key of path.split(".")) node = typeof node === "object" ? node[key] : undefined;
  return typeof node === "string" ? format(node, args) : path;
}

/** Whether the site has that text (for optional wording). */
export function has(path: string): boolean {
  let node: string | Tree | undefined = texts as unknown as Tree;
  for (const key of path.split(".")) node = typeof node === "object" ? node[key] : undefined;
  return typeof node === "string";
}
