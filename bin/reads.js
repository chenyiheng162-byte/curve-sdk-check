#!/usr/bin/env node
// Compare a few documented read-only calls with the contracts on Ethereum mainnet.
// Set ETH_RPC_URL to use your own endpoint.
import { execFile } from 'node:child_process';
import { cpSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { repairPackage } from '../src/repair.js';
import { withInstalled } from '../src/run.js';

const run = promisify(execFile);
const source = fileURLToPath(new URL('../reads', import.meta.url));
let code = 0;

for (const [name, script] of [['@curvefi/api', 'api.js'], ['@curvefi/llamalend-api', 'llamalend.js']]) {
  try {
    await withInstalled(name, 'latest', async (dir, packageDir, version) => {
      const repaired = repairPackage(packageDir);
      console.log(`${name}@${version}${repaired ? ` (after correcting ${repaired} imports in a temporary copy)` : ''}`);
      cpSync(source, join(dir, 'reads'), { recursive: true });
      const { stdout } = await run(process.execPath, [join(dir, 'reads', script)], { cwd: dir, timeout: 120_000, maxBuffer: 16 * 1024 * 1024 });
      const readme = stdout.split('\n').find((l) => l.startsWith('README '));
      if (readme) {
        const { total, missing } = JSON.parse(readme.slice(7));
        if (missing.length) code = Math.max(code, 1);
        console.log(`  README: ${missing.length} of ${total} lendMarket methods in the examples do not exist${missing.length ? `: ${missing.join(', ')}` : ''}`);
      }
      const line = stdout.split('\n').find((l) => l.startsWith('RESULTS '));
      if (!line) throw new Error('the script printed no results');
      for (const r of JSON.parse(line.slice(8))) {
        if (r.status !== 'same') code = Math.max(code, 1);
        console.log(`  ${r.status.padEnd(9)} ${r.name}\n            library: ${r.actual}\n            contract: ${r.expected}`);
      }
    });
  } catch (error) {
    console.error(`check failed for ${name}: ${error.stderr || error.message}`);
    code = 2;
  }
}
process.exitCode = code;
