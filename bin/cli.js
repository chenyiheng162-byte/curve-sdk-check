#!/usr/bin/env node
import { checkPublished } from '../src/run.js';
import { scanPackage } from '../src/scan.js';

const DEFAULTS = ['@curvefi/api', '@curvefi/llamalend-api', '@curvefi/stablecoin-api'];
const HELP = `Usage: curve-sdk-check [--json] [--all] [package[@version] ...]
       curve-sdk-check [--json] [--all] --dir <built package folder>

Without packages it checks: ${DEFAULTS.join(', ')}
Exit code: 0 all import, 1 at least one does not, 2 the check itself failed.`;

const args = process.argv.slice(2);
const flag = (name) => {
  const i = args.indexOf(name);
  if (i >= 0) args.splice(i, 1);
  return i >= 0;
};
if (flag('--help')) {
  console.log(HELP);
  process.exit(0);
}
const json = flag('--json');
const all = flag('--all');

function print(r) {
  const head = `${r.name}@${r.version}`;
  if (r.import) console.log(`${r.import.ok ? 'ok  ' : 'FAIL'} ${head} on Node ${r.node}`);
  else console.log(`${r.problems.length ? 'FAIL' : 'ok  '} ${head} (static scan only)`);
  if (r.import && !r.import.ok) console.log(`     ${r.import.message}`);
  if (r.problems.length) console.log(`     ${r.problems.length} imports to fix, ${r.files} files reached`);
  for (const p of all ? r.problems : r.problems.slice(0, 5)) {
    console.log(`     ${p.file}:${p.line}  ${p.specifier}  ${p.problem}${p.fix ? ` -> ${p.fix}` : ''}`);
  }
  if (!all && r.problems.length > 5) console.log('     ... use --all for the full list');
}

try {
  const results = [];
  if (flag('--dir')) {
    if (args.length !== 1) throw new Error('--dir takes exactly one folder');
    results.push({ name: args[0], ...scanPackage(args[0]) });
  } else {
    const unknown = args.find((a) => a.startsWith('-'));
    if (unknown) throw new Error(`unknown option ${unknown}`);
    for (const spec of args.length ? args : DEFAULTS) results.push(await checkPublished(spec));
  }
  if (json) console.log(JSON.stringify(results, null, 2));
  else results.forEach(print);
  process.exitCode = results.some((r) => (r.import ? !r.import.ok : r.problems.length)) ? 1 : 0;
} catch (error) {
  console.error(`check failed: ${error.stderr || error.message}`);
  process.exitCode = 2;
}
