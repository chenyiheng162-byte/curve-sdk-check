// Read-only calls from the @curvefi/api README, in plain Node.
import curve from '@curvefi/api';
import { Contract, JsonRpcProvider, formatUnits, parseUnits } from 'ethers';
import { compare } from './compare.js';

const url = process.env.ETH_RPC_URL || 'https://ethereum-rpc.publicnode.com';
await curve.init('JsonRpc', { url }, { chainId: 1 });
const pool = curve.getPool('3pool');
const chain = new Contract(
  pool.address,
  ['function get_dy(int128,int128,uint256) view returns (uint256)', 'function balances(uint256) view returns (uint256)'],
  new JsonRpcProvider(url),
);

const results = await compare([
  {
    name: "getPool('3pool').swapExpected('DAI', 'USDC', 1000)",
    library: () => pool.swapExpected('DAI', 'USDC', 1000),
    contract: async () => formatUnits(await chain.get_dy(0, 1, parseUnits('1000', 18)), 6),
  },
  {
    name: "getPool('3pool').stats.underlyingBalances()[0]",
    library: async () => (await pool.stats.underlyingBalances())[0],
    contract: async () => formatUnits(await chain.balances(0), 18),
  },
]);
console.log(`RESULTS ${JSON.stringify(results)}`);
process.exit(0);
