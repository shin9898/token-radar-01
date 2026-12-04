// Which protocols the radar ranks, and why each of the others is left off.
//
// The board answers one question: which protocols record no token of their own yet. The snapshot gives
// three kinds of evidence, and the classifier reads them in this order:
//
//   1. Token fields. gecko_id or symbol set means DefiLlama records a token: the protocol is a
//      "trading" comparable, never a board row. (We say "records no token", never "has none".)
//   2. The house watchlist. It was cut with DefiLlama's parentProtocol, a field the snapshot does not
//      carry, so a watchlist slug is always kept: the house has already ruled out a parent for it.
//   3. For everything else, the house's published rule applied ourselves (it only drew the list above
//      $50M), then our own derivative tests for what the rule cannot see without parentProtocol.
//
// Each excluded protocol keeps the reason code, so the report and the dashboard can show the split.

import type { Protocol, Snapshot } from './snapshot.ts';
import { recordsNoToken } from './snapshot.ts';

export type Verdict =
  | 'watchlist' // on the house list: records no token, no parent protocol
  | 'candidate' // passes the house rule and our derivative tests
  | 'trading' // records a token: a comparable for the value model
  | 'excluded'; // a wrapped / staked / bridged / exchange product, or a versioned duplicate

export interface Classified {
  p: Protocol;
  verdict: Verdict;
  reason: string; // machine code, e.g. "category:Liquid Staking"
}

// House rule, from the kit's input/README.md: categories that are wrapped, staked or bridged products of
// something that already trades, or exchanges' custody.
const HOUSE_EXCLUDED_CATEGORIES = new Set(['Bridge', 'Canonical Bridge', 'Liquid Staking', 'Liquid Restaking', 'Restaked BTC', 'CEX']);
// House rule: a name ending in a version marker is a later deployment of a protocol already counted.
const VERSION_SUFFIX = /\s(V\d+(\.\d+)?|v\d+(\.\d+)?|\d+\.\d+)$/;
// House rule: the whole words wrapped / staked / staking, in any case.
const DERIVATIVE_WORD = /\b(wrapped|staked|staking)\b/i;
// House rule: a name beginning with an exchange's name is that exchange's product.
const EXCHANGE_PREFIX = /^(Binance|Coinbase|Bybit|Kraken|Bitget|OKX|Bitfinex|Gemini)/;

export function classify(snapshot: Snapshot): Classified[] {
  const watch = new Set(snapshot.watchlist);
  return snapshot.protocols.map((p) => {
    if (!recordsNoToken(p)) return { p, verdict: 'trading', reason: 'token:recorded' };
    if (watch.has(p.slug)) return { p, verdict: 'watchlist', reason: 'house:watchlist' };
    if (p.category !== null && HOUSE_EXCLUDED_CATEGORIES.has(p.category)) {
      return { p, verdict: 'excluded', reason: `category:${p.category}` };
    }
    if (VERSION_SUFFIX.test(p.name)) return { p, verdict: 'excluded', reason: 'name:version-suffix' };
    if (DERIVATIVE_WORD.test(p.name)) return { p, verdict: 'excluded', reason: 'name:wrapped-staked-word' };
    if (EXCHANGE_PREFIX.test(p.name)) return { p, verdict: 'excluded', reason: 'name:exchange-prefix' };
    return { p, verdict: 'candidate', reason: 'rule:passes' };
  });
}
