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
  | 'excluded'; // a wrapped / staked / bridged / exchange product, a versioned duplicate, or a module of a traded chain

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

// Our additions, for what the house caught with parentProtocol and the snapshot cannot show.
//
// (a) Categories whose product is, by definition, another asset wrapped: BTC held by a custodian or a
//     bridge and re-issued (Anchor BTC, Decentralized BTC), or a stablecoin re-wrapped.
const WRAPPER_CATEGORIES = new Set(['Anchor BTC', 'Decentralized BTC', 'Stablecoin Wrapper']);
// (b) A name word that is the ticker of a coin that already trades, with a receipt prefix or suffix
//     glued on: stHYPE (staked HYPE), USDCx (wrapped USDC), avETH, YBTC, wBTC, ckBTC. The bare ticker
//     ("Bitcoin", "ETH Vault") does not match: the affix is what marks a derivative receipt. USD alone
//     is not a ticker here, so a protocol's own dollar (YUSD, thUSD) is not taken for a wrapper.
const TRADED_TICKERS = 'BTC|ETH|SOL|HYPE|USDC|USDT|XRP|BNB|AVAX|SUI|APT|TON|TRX|ADA';
const WRAPPED_TICKER = new RegExp(`\\b(?:[a-z]{1,3}|[A-Z])(?:${TRADED_TICKERS})\\b|\\b(?:${TRADED_TICKERS})(?:x|e|0|\\.e)\\b`);
// (c) A sibling of a protocol whose token already trades: the snapshot lists GMX EVM with a token and
//     GMX Solana without one; Kava Lend and Kava Mint. Both are one protocol's product lines, and its
//     token is already out. Matching is on the name's first word, compared case-insensitively, and
//     only when that word is at least 3 characters (so "3F" or "R25" never match by accident).
// (d) A chain's own module, named after the chain it runs on, where that chain's coin already trades:
//     XRPL DEX is the XRP Ledger's built-in order book (XRP), Stellar DEX / AMM are Stellar's (XLM),
//     Plasma One is Plasma's card (XPL). Such a product launches no token of its own: the chain's coin
//     is its token. The snapshot carries no chain list with tokens, so the chains are named here, each
//     with the name words DefiLlama writes for it; a protocol is matched only when its name's first word
//     is one of those words AND the chain is one of its own chains (a "Stellar" brand on Ethereum stays).
//     Chains whose coin we could not confirm as trading on the snapshot day (Tempo, Katana, Reya) are
//     left out on purpose.
const TRADED_CHAINS: Record<string, string[]> = {
  Ripple: ['xrpl', 'xrp', 'ripple'],
  Stellar: ['stellar'],
  Plasma: ['plasma'],
  XION: ['xion'],
};
// First words that name no brand: "Project 0" and "Project X" are two unrelated protocols.
const GENERIC_HEADS = new Set(['project', 'protocol', 'the', 'open', 'super', 'token', 'finance', 'network', 'defi']);

/** The brand a name starts with, or null when the first word is too short or too generic to be one. */
export function nameHead(name: string): string | null {
  const head = name.toLowerCase().split(/[\s\-–:]+/)[0] ?? '';
  return head.length >= 3 && !GENERIC_HEADS.has(head) ? head : null;
}

export function classify(snapshot: Snapshot): Classified[] {
  const watch = new Set(snapshot.watchlist);
  const tradedHeads = new Map<string, string>();
  for (const p of snapshot.protocols) {
    const head = nameHead(p.name);
    if (!recordsNoToken(p) && head !== null && !tradedHeads.has(head)) tradedHeads.set(head, p.name);
  }
  return snapshot.protocols.map((p) => {
    if (!recordsNoToken(p)) return { p, verdict: 'trading', reason: 'token:recorded' };
    if (watch.has(p.slug)) return { p, verdict: 'watchlist', reason: 'house:watchlist' };
    if (p.category !== null && HOUSE_EXCLUDED_CATEGORIES.has(p.category)) {
      return { p, verdict: 'excluded', reason: `category:${p.category}` };
    }
    if (VERSION_SUFFIX.test(p.name)) return { p, verdict: 'excluded', reason: 'name:version-suffix' };
    if (DERIVATIVE_WORD.test(p.name)) return { p, verdict: 'excluded', reason: 'name:wrapped-staked-word' };
    if (EXCHANGE_PREFIX.test(p.name)) return { p, verdict: 'excluded', reason: 'name:exchange-prefix' };
    if (p.category !== null && WRAPPER_CATEGORIES.has(p.category)) {
      return { p, verdict: 'excluded', reason: `wrapper-category:${p.category}` };
    }
    const ticker = p.name.match(WRAPPED_TICKER);
    if (ticker) return { p, verdict: 'excluded', reason: `name:wrapped-ticker:${ticker[0]}` };
    const head = nameHead(p.name);
    const sibling = head === null ? undefined : tradedHeads.get(head);
    if (sibling !== undefined) return { p, verdict: 'excluded', reason: `sibling-of-traded:${sibling}` };
    const word = p.name.toLowerCase().split(/[\s\-–:]+/)[0] ?? '';
    const chain = p.chains.find((c) => TRADED_CHAINS[c]?.includes(word));
    if (chain !== undefined) return { p, verdict: 'excluded', reason: `chain-native:${chain}` };
    return { p, verdict: 'candidate', reason: 'rule:passes' };
  });
}
