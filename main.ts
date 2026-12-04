// token-radar-01 entry (Node 22.18+, standard library only).
//
// Reads the sealed snapshot (/input/snapshot.json, or --input <file|dir>), keeps the protocols that
// record no token and are not a wrapped / staked / bridged product of one that trades (lib/classify.ts),
// values each from the snapshot's own trading comparables (lib/value.ts), gives each a farm plan
// (lib/farm.ts), and writes the ranked board to /output/board.json and the page's data to
// /output/data.js. It copies dashboard/ and screenshots/ to /output and, once screenshots/ holds the
// three images, writes /output/dossier.json with buildDossier from the vendored make.fun library.
//
// Outside the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts --input input/snapshot.json

import { copyFileSync, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier } from './vendor/makefun-board.ts';
import { loadSnapshot } from './lib/snapshot.ts';
import { classify, nameHead } from './lib/classify.ts';
import { buildMultiples, value } from './lib/value.ts';
import { farmSteps } from './lib/farm.ts';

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

const snapshot = loadSnapshot(inputFile);
const classified = classify(snapshot);
const multiples = buildMultiples(snapshot);

const ranked = classified
  .filter((c) => c.verdict === 'watchlist' || c.verdict === 'candidate')
  .map((c) => ({ c, v: value(c.p, snapshot, multiples) }))
  .sort((a, b) => b.v.implied_value_usd - a.v.implied_value_usd || (a.c.p.slug < b.c.p.slug ? -1 : 1));

// Product families on the board: Exponent Yield Exchange, Exponent Risk Tranching and Exponent Strategy
// Vaults record no token between them, so one launch would likely cover all three. Each keeps its own
// row and value (their sum is the family's), and its farm plan names the others.
const families = new Map<string, string[]>();
for (const { c } of ranked) {
  const head = nameHead(c.p.name);
  if (head !== null) families.set(head, [...(families.get(head) ?? []), c.p.name]);
}
const siblingsOf = (name: string) => {
  const head = nameHead(name);
  return head === null ? [] : (families.get(head) ?? []).filter((n) => n !== name);
};

const rows = ranked.map(({ c, v }, i) => ({
  slug: c.p.slug,
  name: c.p.name,
  rank: i + 1,
  implied_value_usd: v.implied_value_usd,
  farm_steps: farmSteps(c.p, { implied_value_usd: v.implied_value_usd, days_tracked: v.days_tracked, siblings: siblingsOf(c.p.name) }),
  family: siblingsOf(c.p.name),
  category: c.p.category,
  chains: c.p.chains,
  tvl_usd: c.p.tvl_usd,
  change_7d: c.p.change_7d,
  listed_at: c.p.listed_at,
  days_tracked: v.days_tracked,
  on_watchlist: c.verdict === 'watchlist',
  multiple: Number(v.multiple.toFixed(4)),
  multiple_basis: v.multiple_basis,
  momentum: Number(v.momentum.toFixed(4)),
  maturity: Number(v.maturity.toFixed(4)),
}));

if (rows.length < 100) {
  process.stderr.write(`token radar: only ${rows.length} rows; the board needs at least 100\n`);
  process.exit(1);
}

const excluded = classified
  .filter((c) => c.verdict === 'excluded')
  .map((c) => ({ slug: c.p.slug, name: c.p.name, category: c.p.category, tvl_usd: c.p.tvl_usd, reason: c.reason }));
const trading = classified
  .filter((c) => c.verdict === 'trading')
  .map((c) => ({ slug: c.p.slug, name: c.p.name, category: c.p.category, tvl_usd: c.p.tvl_usd, mcap_usd: c.p.mcap_usd, symbol: c.p.symbol }));

mkdirSync(out, { recursive: true });
writeFileSync(join(out, 'board.json'), `${JSON.stringify({ as_of: snapshot.as_of, source: snapshot.source, rows })}\n`);
const pageData = {
  as_of: snapshot.as_of,
  source: snapshot.source,
  floor_usd: snapshot.floor_usd,
  field_multiple: multiples.field,
  rows,
  excluded,
  trading,
};
writeFileSync(join(out, 'data.js'), `window.RADAR = ${JSON.stringify(pageData)};\n`);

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

// buildDossier refuses an empty screenshots/, so the dossier waits until the three images exist.
if (shots.length > 0) {
  writeFileSync(
    join(out, 'dossier.json'),
    buildDossier(out, { text_max_bytes: 65_536, screenshots: { max: 4, max_bytes: 524_288 }, dashboard: { max_files: 400, max_bytes: 4_194_304 } }),
  );
} else {
  process.stderr.write('token radar: screenshots/ is empty, dossier.json not written\n');
}

const counts = { watchlist: 0, candidate: 0, trading: 0, excluded: 0 };
for (const c of classified) counts[c.verdict]++;
process.stdout.write(
  `token radar: ${rows.length} rows written to ${join(out, 'board.json')} ` +
    `(watchlist ${counts.watchlist}, candidates ${counts.candidate}, excluded ${counts.excluded}, trading ${counts.trading})\n`,
);
