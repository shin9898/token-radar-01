// The sealed snapshot's shape and a strict loader.
//
// input/README.md of the kit fixes the format: an object with as_of, source, floor_usd, protocols and
// watchlist, every protocol carrying exactly ten fields. The loader checks that shape before anything
// is ranked, so a changed format stops the run with a message instead of producing a quiet wrong board.

import { readFileSync } from 'node:fs';

export interface Protocol {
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

export interface Snapshot {
  as_of: string;
  source: string;
  floor_usd: number;
  protocols: Protocol[];
  watchlist: string[];
}

const FIELDS = ['slug', 'name', 'category', 'chains', 'tvl_usd', 'change_7d', 'mcap_usd', 'listed_at', 'gecko_id', 'symbol'];

export function loadSnapshot(file: string): Snapshot {
  const raw = JSON.parse(readFileSync(file, 'utf8')) as Snapshot;
  const problems: string[] = [];
  if (typeof raw.as_of !== 'string') problems.push('as_of is not a string');
  if (typeof raw.floor_usd !== 'number') problems.push('floor_usd is not a number');
  if (!Array.isArray(raw.protocols)) problems.push('protocols is not an array');
  if (!Array.isArray(raw.watchlist)) problems.push('watchlist is not an array');
  if (problems.length === 0) {
    for (const p of raw.protocols) {
      const keys = Object.keys(p).sort();
      if (keys.join(',') !== [...FIELDS].sort().join(',')) {
        problems.push(`protocol ${p.slug ?? '?'} has fields ${keys.join(',')}`);
        break;
      }
    }
    const slugs = new Set(raw.protocols.map((p) => p.slug));
    const missing = raw.watchlist.filter((s) => !slugs.has(s));
    if (missing.length > 0) problems.push(`watchlist names unknown slugs: ${missing.slice(0, 5).join(', ')}`);
  }
  if (problems.length > 0) throw new Error(`snapshot ${file} is not in the expected format: ${problems.join('; ')}`);
  return raw;
}

/** A protocol "records no token" when DefiLlama gives it neither a CoinGecko id nor a ticker. */
export function recordsNoToken(p: Protocol): boolean {
  return p.gecko_id === null && p.symbol === null;
}

/** Whole days from listed_at to the snapshot date, or null when DefiLlama gives no listing day. */
export function daysTracked(p: Protocol, asOf: string): number | null {
  if (p.listed_at === null) return null;
  const days = Math.floor((Date.parse(asOf) - Date.parse(p.listed_at)) / 86_400_000);
  return Number.isFinite(days) ? Math.max(0, days) : null;
}
