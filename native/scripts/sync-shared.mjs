// The site's pure rules the app runs as they are (no imports, no server code), copied so both compute the same
// thing: tournament fixtures and standings (src/lib/domain/tournament.ts). Run after changing them: npm run shared
import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";

const FILES = ["tournament.ts"];
for (const name of FILES) {
  const source = readFileSync(fileURLToPath(new URL(`../../src/lib/domain/${name}`, import.meta.url)), "utf8");
  if (/^import /m.test(source)) throw new Error(`${name} imports other files; it can't be shared as it is`);
  const header = `// Copied from the site's src/lib/domain/${name} by scripts/sync-shared.mjs. Change it there, then run: npm run shared\n`;
  writeFileSync(fileURLToPath(new URL(`../src/lib/shared/${name}`, import.meta.url)), header + source);
  console.log(`src/lib/shared/${name}: copied`);
}
