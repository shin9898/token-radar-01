// Farm plans: what a reader does to farm a protocol before (or after) it issues a token.
//
// A plan is 3 to 12 steps of 20 to 600 characters (the gate's farm_steps row). Every step is built from
// the protocol's own record: its category picks the qualifying action, its chains pick where and what
// gas costs, its TVL sizes a position's share, its 7-day change sets the exit line, and its implied value
// turns that share into dollars. Nothing in a plan is a forecast that a token will be issued.

import type { Protocol } from './snapshot.ts';

interface Action {
  verb: string; // the qualifying action
  cadence: string; // how often, over how long
  txs: number; // transactions to enter, for the gas estimate
  risk: string; // the risk specific to that action
}

// The qualifying action per category: the usage that points programmes and retroactive drops of that
// kind of protocol have counted (deposits held over time, volume on distinct days, borrowing).
const ACTIONS: Record<string, Action> = {
  Dexs: { verb: 'provide liquidity to one of its two or three deepest pairs and make a few swaps through it', cadence: 'swap on at least 4 distinct weeks; re-centre a concentrated range when price leaves it', txs: 4, risk: 'impermanent loss on the pair' },
  Lending: { verb: 'supply a stablecoin, then borrow up to 30% of it against that supply', cadence: 'keep both legs open for at least 60 days; check the health factor weekly', txs: 3, risk: 'liquidation if the collateral falls; keep the health factor above 2' },
  Derivatives: { verb: 'open small, hedged perp positions (long here, short the same size elsewhere)', cadence: 'trade on at least 10 distinct days over 6 weeks; fees, not size, are what you pay for', txs: 6, risk: 'funding and fees; a hedge on another venue removes the price risk' },
  'Risk Curators': { verb: 'deposit a stablecoin into the largest vault it curates', cadence: 'leave it for at least 90 days; points usually accrue per dollar-day', txs: 2, risk: "bad debt in the curated markets; read the vault's market list first" },
  'Onchain Capital Allocator': { verb: 'deposit into its flagship vault', cadence: 'hold the vault shares for at least 90 days without moving them', txs: 2, risk: 'strategy loss and withdrawal queues; check the redemption delay before depositing' },
  Yield: { verb: 'deposit into its main yield product and keep the receipt token', cadence: 'hold for at least 60 days; do not sell the receipt, which usually ends accrual', txs: 2, risk: 'the receipt trading below par' },
  'Yield Aggregator': { verb: 'deposit into its largest auto-compounding vault', cadence: 'leave it to compound for at least 60 days', txs: 2, risk: 'smart-contract risk in each underlying strategy' },
  RWA: { verb: 'subscribe to its tokenised fund or note (KYC may be required)', cadence: 'hold through at least one distribution or 90 days, whichever is longer', txs: 2, risk: 'redemption windows and issuer risk' },
  CDP: { verb: 'open a vault and mint its stablecoin at a collateral ratio well above the minimum', cadence: 'keep the vault open for at least 60 days; deploy the minted stablecoin in its own pools', txs: 3, risk: 'liquidation and a depeg of the minted stablecoin' },
  'Basis Trading': { verb: 'mint or deposit into its delta-neutral product', cadence: 'hold the yield-bearing receipt for at least 60 days', txs: 2, risk: 'negative funding periods and the receipt trading below par' },
  Chain: { verb: 'bridge to it and use two or three of its native apps', cadence: 'transact on at least 8 distinct weeks; chains have often counted active weeks', txs: 5, risk: 'bridge risk on the way in and out' },
  'Prediction Market': { verb: 'take small positions on several liquid markets', cadence: 'trade in at least 5 distinct weeks and hold some positions to resolution', txs: 5, risk: 'losing the stake on each market' },
  'Staking Pool': { verb: 'delegate through its pool', cadence: 'stay delegated through at least 3 reward epochs', txs: 2, risk: 'slashing and unbonding delays' },
};

const DEFAULT_ACTION: Action = { verb: 'use its main product with a small deposit', cadence: 'keep the position open for at least 60 days', txs: 2, risk: 'smart-contract risk' };

// Typical gas per transaction by chain family. A plan states it so the reader can size the position
// against it; the figures are typical ranges, not quotes, and the step says to check before sending.
const HIGH_GAS = new Set(['Ethereum']);
const NEGLIGIBLE_GAS = new Set(['Solana', 'Sui', 'Aptos', 'Stellar', 'XRPL', 'Algorand', 'Near', 'Ton', 'Tron', 'Hyperliquid L1', 'Bitcoin', 'Lightning', 'Stacks', 'Starknet']);

function gasPerTx(chain: string): { low: number; high: number } {
  if (HIGH_GAS.has(chain)) return { low: 2, high: 20 };
  if (NEGLIGIBLE_GAS.has(chain)) return { low: 0.01, high: 0.05 };
  return { low: 0.05, high: 0.5 };
}

function usd(n: number): string {
  if (n >= 1e9) return `$${(n / 1e9).toFixed(2)}B`;
  if (n >= 1e6) return `$${(n / 1e6).toFixed(1)}M`;
  if (n >= 1e3) return `$${(n / 1e3).toFixed(1)}K`;
  if (n >= 1) return `$${n.toFixed(2)}`;
  return `$${n.toFixed(2)}`;
}

export interface FarmContext {
  implied_value_usd: number;
  days_tracked: number | null;
  siblings: string[]; // other board protocols of the same family (no token recorded for any of them)
}

export function farmSteps(p: Protocol, ctx: FarmContext): string[] {
  const a = (p.category && ACTIONS[p.category]) || DEFAULT_ACTION;
  const chain = p.chains[0] ?? 'its main chain';
  const gas = gasPerTx(chain);
  const deposit = 1000;
  const share = deposit / p.tvl_usd;
  const perPercent = ctx.implied_value_usd * 0.01 * share;
  const exitLine = Math.min(-15, Math.round((p.change_7d ?? 0) - 15));
  const steps = [
    `Fund a wallet on ${chain}${p.chains.length > 1 ? ` (it also runs on ${p.chains.slice(1, 4).join(', ')}${p.chains.length > 4 ? ' and more' : ''})` : ''}; gas there is typically ${usd(gas.low)}–${usd(gas.high)} a transaction, about ${usd(gas.low * a.txs * 2)}–${usd(gas.high * a.txs * 2)} to enter and exit. Check the app's contract addresses against its own docs before signing.`,
    `${a.verb[0]!.toUpperCase()}${a.verb.slice(1)}. A $1,000 position is ${(share * 100).toPrecision(2)}% of its ${usd(p.tvl_usd)} TVL; for every 1% of the ${usd(ctx.implied_value_usd)} implied value a drop gave depositors pro rata, it would earn about ${usd(perPercent)}.`,
    `Timing: ${a.cadence}. ${ctx.days_tracked === null ? 'DefiLlama gives no listing day, so check its docs for a points page first.' : `It has run ${ctx.days_tracked} days on DefiLlama with no token recorded.`}`,
    `Risk and exit: ${a.risk}. Exit if its TVL falls more than ${-exitLine}% in a week (this week: ${p.change_7d === null ? 'not reported' : `${p.change_7d >= 0 ? '+' : ''}${p.change_7d.toFixed(1)}%`}), or once a token is live and its claim is done.`,
  ];
  if (ctx.siblings.length > 0) {
    steps.push(`Spread across its product family (${ctx.siblings.slice(0, 4).join(', ')}): none records a token, and one launch would likely count usage of all of them.`);
  }
  return steps;
}
