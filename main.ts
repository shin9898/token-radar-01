// token-radar-01 entry — Phase 0 skeleton (Node 22.18+, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), ranks every protocol that
// records no token by a placeholder implied value, and writes /output/board.json. It copies dashboard/
// and screenshots/ to /output and, when screenshots/ holds at least one image, writes
// /output/dossier.json with buildDossier from the vendored make.fun library.
//
// The valuation here is a stub (TVL times a flat multiple) so the kit's check and bundle can run end to
// end. The real model, the dashboard and the screenshots come in later phases.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input <kit>/input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';

interface Protocol {
  slug: string;
  name: string;
  category: string | null;
  chains: string[];
  tvl_usd: number;
  change_7d: number | null;
  mcap_usd: number | null;
  listed_at: string | null;
  gecko_id: string | null;
  symbol: string | null;
}

interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

interface BoardRow {
  slug: string;
  name: string;
  rank: number;
  implied_value_usd: number;
  farm_steps: string[];
}

const IMPLIED_VALUE_MAX = 100_000_000_000_000;
// Placeholder multiple of TVL; replaced by a real model in Phase 1.
const STUB_TVL_MULTIPLE = 0.5;

function arg(name: string, fallback: string): string {
  const at = process.argv.indexOf(`--${name}`);
  if (at >= 0 && at + 1 < process.argv.length) return process.argv[at + 1]!;
  return fallback;
}

const here = fileURLToPath(new URL('.', import.meta.url));
const inputArg = arg('input', '/input');
const inputFile = inputArg.endsWith('.json') ? inputArg : join(inputArg, 'snapshot.json');
if (!existsSync(inputFile)) {
  process.stderr.write(`token radar: no snapshot at ${inputFile}\n`);
  process.exit(2);
}
const out = arg('output', process.env.MAKEFUN_OUTPUT_DIR ?? '/output');

const snapshot = JSON.parse(readFileSync(inputFile, 'utf8')) as Snapshot;

const pretoken = snapshot.protocols.filter((p) => p.gecko_id === null && p.symbol === null);
const rows: BoardRow[] = pretoken
  .map((p) => ({ p, value: Math.min(IMPLIED_VALUE_MAX, Math.max(1, Math.trunc(p.tvl_usd * STUB_TVL_MULTIPLE))) }))
  .sort((a, b) => b.value - a.value || (a.p.slug < b.p.slug ? -1 : 1))
  .map(({ p, value }, i) => ({
    slug: p.slug,
    name: p.name,
    rank: i + 1,
    implied_value_usd: value,
    farm_steps: [`Deposit into ${p.name} on ${p.chains[0] ?? 'its main chain'} and hold the position.`],
  }));

if (rows.length < 100) {
  process.stderr.write(`token radar: only ${rows.length} rows; the board needs at least 100\n`);
  process.exit(1);
}

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ rows })}\n`);
writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify({ as_of: snapshot.as_of, rows })};\n`);

function copyFiles(from: string, to: string): string[] {
  if (!existsSync(from)) return [];
  mkdirSync(to, { recursive: true });
  const copied: string[] = [];
  for (const name of readdirSync(from)) {
    if (name.startsWith('.')) continue;
    const path = join(from, name);
    if (!statSync(path).isFile()) continue;
    copyFileSync(path, join(to, name));
    copied.push(name);
  }
  return copied;
}

copyFiles(join(here, 'dashboard'), join(out, 'dashboard'));
const shots = copyFiles(join(here, 'screenshots'), join(out, 'screenshots'));

// buildDossier refuses an empty screenshots/; the skeleton has none yet, so the dossier waits for Phase 1.
if (shots.length > 0) {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
  );
} else {
  process.stderr.write('token radar: screenshots/ is empty, dossier.json not written (Phase 0 skeleton)\n');
}

process.stdout.write(`token radar: ${rows.length} rows written to ${join(out, 'board.json')}\n`);
