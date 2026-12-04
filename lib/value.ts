// Implied value: what a protocol's token would be worth if its record stayed as it is.
//
// Every number comes from the snapshot itself:
//
//   implied = TVL × multiple(category) × momentum(change_7d) × maturity(days tracked)
//
// multiple — the market-cap-to-TVL ratio that tokens already trading in the same category carry. The
//   comparables are the snapshot's own protocols with a recorded token and market cap. Categories hold
//   few of them (often 1 or 2, and one outlier at 400×), so the category's median is shrunk toward the
//   median of all comparables in log space: weight n / (n + PRIOR_WEIGHT) on the category, the rest on
//   the whole field. A category with no comparable takes the field's median.
// momentum — one week's TVL change carried forward once, bounded so a single week cannot move the value
//   by more than MOMENTUM_BOUND either way.
// maturity — TVL that has stayed longer is more likely to be the protocol's own rather than a points
//   campaign's. Weight rises from MATURITY_FLOOR at listing to 1 at MATURITY_FULL_DAYS; a protocol with
//   no listing day takes the middle of that range.

import type { Protocol, Snapshot } from './snapshot.ts';
import { daysTracked } from './snapshot.ts';

export const PRIOR_WEIGHT = 5;
export const MOMENTUM_BOUND = 0.25;
export const MATURITY_FLOOR = 0.5;
export const MATURITY_FULL_DAYS = 365;
const IMPLIED_VALUE_MAX = 100_000_000_000_000;

export interface Multiples {
  field: number; // median mcap/TVL of every comparable
  fieldCount: number;
  byCategory: Map<string, { multiple: number; count: number; raw: number }>;
}

export interface Valuation {
  implied_value_usd: number;
  multiple: number;
  multiple_basis: string; // e.g. "Lending: 15 comparables, median 0.13×, shrunk to 0.15×"
  momentum: number;
  maturity: number;
  days_tracked: number | null;
}

function median(values: number[]): number {
  const s = [...values].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 === 1 ? s[mid]! : (s[mid - 1]! + s[mid]!) / 2;
}

export function buildMultiples(snapshot: Snapshot): Multiples {
  const comps = snapshot.protocols.filter((p) => p.mcap_usd !== null && p.mcap_usd > 0 && p.tvl_usd > 0);
  const ratio = (p: Protocol) => p.mcap_usd! / p.tvl_usd;
  const field = median(comps.map(ratio));
  const groups = new Map<string, number[]>();
  for (const p of comps) {
    const key = p.category ?? 'Uncategorised';
    groups.set(key, [...(groups.get(key) ?? []), ratio(p)]);
  }
  const byCategory = new Map<string, { multiple: number; count: number; raw: number }>();
  for (const [category, ratios] of groups) {
    const n = ratios.length;
    const raw = median(ratios);
    const w = n / (n + PRIOR_WEIGHT);
    byCategory.set(category, { multiple: Math.exp(w * Math.log(raw) + (1 - w) * Math.log(field)), count: n, raw });
  }
  return { field, fieldCount: comps.length, byCategory };
}

export function value(p: Protocol, snapshot: Snapshot, m: Multiples): Valuation {
  const cat = m.byCategory.get(p.category ?? 'Uncategorised');
  const multiple = cat?.multiple ?? m.field;
  const basis = cat
    ? `${p.category}: ${cat.count} trading comparable${cat.count === 1 ? '' : 's'}, median ${cat.raw.toFixed(2)}×, shrunk toward the field's ${m.field.toFixed(2)}× to ${multiple.toFixed(2)}×`
    : `${p.category ?? 'no category'}: no trading comparable, the field median of ${m.fieldCount} tokens, ${m.field.toFixed(2)}×`;
  const g = (p.change_7d ?? 0) / 100;
  const momentum = 1 + Math.max(-MOMENTUM_BOUND, Math.min(MOMENTUM_BOUND, g));
  const days = daysTracked(p, snapshot.as_of);
  const maturity =
    days === null
      ? (MATURITY_FLOOR + 1) / 2
      : MATURITY_FLOOR + (1 - MATURITY_FLOOR) * Math.min(1, days / MATURITY_FULL_DAYS);
  const implied = Math.trunc(p.tvl_usd * multiple * momentum * maturity);
  return {
    implied_value_usd: Math.min(IMPLIED_VALUE_MAX, Math.max(1, implied)),
    multiple,
    multiple_basis: basis,
    momentum,
    maturity,
    days_tracked: days,
  };
}
