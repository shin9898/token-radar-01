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

function quantile(sorted: number[], q: number): number {
  return sorted[Math.floor(q * (sorted.length - 1))]!;
}

export function buildMultiples(snapshot: Snapshot): Multiples {
  // One token, one comparable. DefiLlama repeats a token's whole market cap on every deployment that
  // shares it (Aave V2 and Aave V3 each carry AAVE's), so a ratio per row reads AAVE's cap against one
  // deployment's TVL (19× for Aave V2). Rows are grouped by gecko_id (else symbol): the cap is read once
  // against the TVL of every row of that token, and the group takes the category of its largest row.
  const tokens = new Map<string, { mcap: number; tvl: number; lead: Protocol }>();
  for (const p of snapshot.protocols) {
    const key = p.gecko_id ?? p.symbol;
    if (key === null || p.tvl_usd <= 0) continue;
    const t = tokens.get(key);
    if (!t) tokens.set(key, { mcap: p.mcap_usd ?? 0, tvl: p.tvl_usd, lead: p });
    else {
      t.mcap = Math.max(t.mcap, p.mcap_usd ?? 0);
      t.tvl += p.tvl_usd;
      if (p.tvl_usd > t.lead.tvl_usd) t.lead = p;
    }
  }
  const comps = [...tokens.values()].filter((t) => t.mcap > 0).map((t) => ({ category: t.lead.category, ratio: t.mcap / t.tvl }));
  // Winsorise to the field's 5th–95th percentile: a token priced at 400× its TVL (a prediction market's)
  // or 0.0003× (a bridge's) says more about that token than about its category.
  const sorted = comps.map((c) => c.ratio).sort((a, b) => a - b);
  const lo = quantile(sorted, 0.05);
  const hi = quantile(sorted, 0.95);
  for (const c of comps) c.ratio = Math.min(hi, Math.max(lo, c.ratio));
  const field = median(comps.map((c) => c.ratio));
  const groups = new Map<string, number[]>();
  for (const c of comps) {
    const key = c.category ?? 'Uncategorised';
    groups.set(key, [...(groups.get(key) ?? []), c.ratio]);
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
