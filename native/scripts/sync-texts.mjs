// The site's Arabic texts, copied from messages/ar.json so the app and the site say the same thing in every
// screen (only the site's own landing page, footer and page titles stay out). Run after changing them: npm run texts
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const site = JSON.parse(readFileSync(fileURLToPath(new URL("../../messages/ar.json", import.meta.url)), "utf8"));
const SITE_ONLY = new Set(["meta", "footer", "home"]);
const out = { matchStatus: site.match.status, ...Object.fromEntries(Object.entries(site).filter(([k]) => !SITE_ONLY.has(k))) };
writeFileSync(fileURLToPath(new URL("../src/lib/site-texts.json", import.meta.url)), `${JSON.stringify(out, null, 2)}\n`);
console.log(`src/lib/site-texts.json: ${Object.keys(out.errors).length} errors, ${Object.keys(out.validation).length} field messages`);
