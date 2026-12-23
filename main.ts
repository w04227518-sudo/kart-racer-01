// Neon Harbor Grand Prix — entry point for the make.fun kart racer bounty.
//
// The playable game lives in game/ as plain static files (index.html plus one
// ES module, no library, no network). This program hands it in: it copies
// game/ and screenshots/ from beside this file into the output directory and
// writes dossier.json there with the vendored make.fun library, so the judge
// reads exactly the tree that was submitted.
//
// Local run:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
// Play it:    node serve.ts   then open http://localhost:8080

import { cpSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const outputDir = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The caps the scorer enforces for this bounty. Passing them here makes a
// local run fail in exactly the places the grader would refuse the entry,
// instead of discovering an oversized screenshot after submission.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

function copyTree(name: string): void {
  const from = join(here, name);
  if (!existsSync(from)) {
    throw new Error(`main.ts: ${name}/ is missing beside main.ts`);
  }
  cpSync(from, join(outputDir, name), { recursive: true });
}

// Fail loudly on the two mistakes that silently sink a game entry: a missing
// page and a screenshot set the dossier would refuse (wrong count or size).
function validateEntry(): void {
  if (!existsSync(join(here, 'game', 'index.html'))) {
    throw new Error('main.ts: game/index.html is missing');
  }
  const shots = readdirSync(join(here, 'screenshots'))
    .filter((name) => !name.startsWith('.'))
    .sort();
  if (shots.length < 3 || shots.length > caps.screenshots!.max) {
    throw new Error(`main.ts: screenshots/ holds ${shots.length} images, want 3 or 4`);
  }
  for (const name of shots) {
    const bytes = statSync(join(here, 'screenshots', name)).size;
    if (bytes > caps.screenshots!.max_bytes) {
      throw new Error(`main.ts: screenshots/${name} is ${bytes} bytes, over the 256 KiB cap`);
    }
  }
  console.log(`entry ok: game/index.html present, ${shots.length} screenshots within caps`);
}

validateEntry();
mkdirSync(outputDir, { recursive: true });
copyTree('game');
copyTree('screenshots');

try {
  const dossier = buildDossier(outputDir, caps);
  writeFileSync(join(outputDir, 'dossier.json'), dossier);
  console.log(`dossier.json written (${dossier.length} bytes) to ${outputDir}`);
} catch (err) {
  if (err instanceof DossierError) {
    console.error(`main.ts: dossier refused (${err.limit ?? 'rule'}): ${err.message}`);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
