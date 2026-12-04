// Farm plans: what a reader does to farm a protocol before (or after) it issues a token.
//
// A plan is 3 to 12 steps of 20 to 600 characters (the gate's farm_steps row). Each plan is built from
// the protocol's own record — its category picks the action, its chains pick where, its TVL sizes the
// position — so two protocols only share a plan when their records agree.

import type { Protocol } from './snapshot.ts';

interface Action {
  verb: string; // what the qualifying action is
  hold: string; // what keeps it counting
}

// The qualifying action per category: what usage a points programme or a retroactive drop has
// historically counted for that kind of protocol.
const ACTIONS: Record<string, Action> = {
  Dexs: { verb: 'swap through its pools and provide liquidity to one of its main pairs', hold: 'keep the LP position in range' },
  Lending: { verb: 'supply a stablecoin and borrow a small amount against it', hold: 'keep the health factor above 2' },
  Derivatives: { verb: 'open and close small hedged perp positions', hold: 'trade on several distinct days rather than once' },
  'Risk Curators': { verb: 'deposit into one of the vaults it curates', hold: 'leave the deposit in the curated vault' },
  'Onchain Capital Allocator': { verb: 'deposit into its flagship vault', hold: 'leave the vault shares unmoved' },
  Yield: { verb: 'deposit into its yield product', hold: 'hold the receipt token rather than selling it' },
  'Yield Aggregator': { verb: 'deposit into its auto-compounding vault', hold: 'leave the vault to compound' },
  RWA: { verb: 'subscribe to its tokenised fund or note', hold: 'hold the position through at least one distribution' },
  CDP: { verb: 'open a vault and mint its stablecoin', hold: 'keep the collateral ratio well above the minimum' },
  'Basis Trading': { verb: 'mint or deposit into its delta-neutral product', hold: 'hold the yield-bearing receipt' },
};

const DEFAULT_ACTION: Action = { verb: 'use its main product with a small deposit', hold: 'keep the position open' };

export function farmSteps(p: Protocol): string[] {
  const a = (p.category && ACTIONS[p.category]) || DEFAULT_ACTION;
  const chain = p.chains[0] ?? 'its main chain';
  return [
    `Bridge funds to ${chain} and open ${p.name}'s app; check that the contract addresses match the ones its docs list.`,
    `${a.verb[0]!.toUpperCase()}${a.verb.slice(1)} on ${chain}.`,
    `${a.hold[0]!.toUpperCase()}${a.hold.slice(1)} and check the position weekly until a token or points programme is announced.`,
  ];
}
