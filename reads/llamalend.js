// Read-only calls documented for @curvefi/llamalend-api, in plain Node.
import { readFileSync } from 'node:fs';
import { createLlamalend } from '@curvefi/llamalend-api';
import { Contract, JsonRpcProvider, formatUnits } from 'ethers';
import { compare } from './compare.js';
import { missingMethods } from './readme.js';

const url = process.env.ETH_RPC_URL || 'https://ethereum-rpc.publicnode.com';
const llamalend = createLlamalend();
await llamalend.init('JsonRpc', { url }, {});
await llamalend.lendMarkets.fetchMarkets();
const market = llamalend.getLendMarket('one-way-market-0'); // the market the README uses

const provider = new JsonRpcProvider(url);
const amm = new Contract(market.addresses.amm, ['function rate() view returns (uint256)'], provider);
const controller = new Contract(
  market.addresses.controller,
  [
    'function total_debt() view returns (uint256)',
    'function loans(uint256) view returns (address)',
    'function debt(address) view returns (uint256)',
    'function health(address, bool) view returns (int256)',
  ],
  provider,
);
const borrower = await controller.loans(0);
// The AMM stores a rate per second with 18 decimals.
const borrowApr = async () => formatUnits((await amm.rate()) * 31_536_000n * 100n, 18);

const results = await compare([
  // First on purpose: rates(false) and later calls fill the cache that rates() reads.
  { name: 'stats.rates().borrowApr', library: async () => (await market.stats.rates()).borrowApr, contract: borrowApr },
  { name: 'stats.rates(false).borrowApr', library: async () => (await market.stats.rates(false)).borrowApr, contract: borrowApr },
  {
    name: 'stats.totalDebt(false, false)',
    library: () => market.stats.totalDebt(false, false),
    contract: async () => formatUnits(await controller.total_debt(), 18),
  },
  {
    name: 'userPosition.userState(borrower).debt',
    library: async () => (await market.userPosition.userState(borrower)).debt,
    contract: async () => formatUnits(await controller.debt(borrower), 18),
  },
  {
    name: 'userPosition.userHealth(true, borrower)',
    library: () => market.userPosition.userHealth(true, borrower),
    contract: async () => formatUnits((await controller.health(borrower, true)) * 100n, 18),
  },
]);
const readme = readFileSync(new URL('../node_modules/@curvefi/llamalend-api/README.md', import.meta.url), 'utf8');
console.log(`README ${JSON.stringify(missingMethods(readme, 'lendMarket', market))}`);
console.log(`RESULTS ${JSON.stringify(results)}`);
process.exit(0);
