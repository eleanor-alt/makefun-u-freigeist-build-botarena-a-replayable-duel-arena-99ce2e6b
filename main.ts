// BotArena entry program (Node 22, standard library only).
// It hands the app in: copies game/ (the static BotArena app — index.html
// plus plain ES modules, no build step, no network) and screenshots/ from
// beside this file to /output, then writes /output/dossier.json with
// make.fun's vendored buildDossier library, unchanged, under the gate caps.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Serve the app itself with `node serve.ts`, then open http://localhost:8080.

import { cpSync, existsSync, mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { buildDossier, DossierError, type DossierCaps } from "./vendor/makefun-game.ts";

const here = fileURLToPath(new URL(".", import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? "/output";

mkdirSync(out, { recursive: true });
cpSync(join(here, "game"), join(out, "game"), { recursive: true });
mkdirSync(join(out, "screenshots"), { recursive: true });
if (existsSync(join(here, "screenshots"))) {
  cpSync(join(here, "screenshots"), join(out, "screenshots"), { recursive: true });
}

// The gate's caps: dossier source text, screenshot count/size, and the
// game/ tree limits. Only text_max_bytes shapes the dossier bytes; the
// rest refuse an entry the gate would refuse anyway.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

try {
  writeFileSync(join(out, "dossier.json"), buildDossier(out, caps));
  console.log("BotArena: wrote game/, screenshots/ and dossier.json to", out);
} catch (error) {
  if (!(error instanceof DossierError)) throw error;
  console.error("BotArena: buildDossier refused this entry:", error.message);
  process.exitCode = 1;
}
