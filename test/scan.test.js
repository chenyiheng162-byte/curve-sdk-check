import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { spawnSync } from 'node:child_process';
import { after, test } from 'node:test';
import { listImports, scanPackage } from '../src/scan.js';
import { compare } from '../reads/compare.js';
import { missingMethods } from '../reads/readme.js';
import { repairPackage } from '../src/repair.js';
import { parseSpec, summariseError, tryImport } from '../src/run.js';

const made = [];
after(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

function fixture(files, pkg = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'curve-sdk-check-test-'));
  made.push(dir);
  const all = { 'package.json': JSON.stringify({ name: 'x', version: '1.0.0', type: 'module', main: 'lib/index.js', ...pkg }), ...files };
  for (const [name, body] of Object.entries(all)) {
    mkdirSync(dirname(join(dir, name)), { recursive: true });
    writeFileSync(join(dir, name), body);
  }
  return dir;
}
const cli = (...args) => spawnSync(process.execPath, [new URL('../bin/cli.js', import.meta.url).pathname, ...args], { encoding: 'utf8' });

test('a clean package has no problems', () => {
  const r = scanPackage(fixture({ 'lib/index.js': 'import { a } from "./a.js";\nexport { a };', 'lib/a.js': 'export const a = 1;' }));
  assert.deepEqual(r.problems, []);
  assert.equal(r.files, 2);
});

test('directory and extensionless imports are reported with a fix, and followed', () => {
  const r = scanPackage(
    fixture({
      'lib/index.js': 'import {\n  M,\n} from "./modules/v1";\nexport { M };',
      'lib/modules/v1/index.js': "export { M } from './m';",
      'lib/modules/v1/m.js': 'export const M = 1;',
    }),
  );
  assert.deepEqual(r.problems, [
    { file: 'lib/index.js', line: 3, specifier: './modules/v1', problem: 'directory-import', fix: './modules/v1/index.js' },
    { file: 'lib/modules/v1/index.js', line: 1, specifier: './m', problem: 'missing-extension', fix: './m.js' },
  ]);
});

test('removed import assertions are reported', () => {
  const r = scanPackage(fixture({ 'lib/index.js': "import abi from './abi.json' assert { type: 'json' };", 'lib/abi.json': '[]' }));
  assert.equal(r.problems[0].problem, 'assert-syntax');
});

test('JSON imports need an import attribute', () => {
  const files = (line) => ({ 'lib/index.js': line, 'lib/abi.json': '[]' });
  const scan = (line) => scanPackage(fixture(files(line))).problems.map((p) => p.problem);
  assert.deepEqual(scan('import abi from "./abi.json";'), ['json-attribute']);
  assert.deepEqual(scan('import abi from "./abi.json" with { type: "json" };'), []);
  assert.deepEqual(scan('await import("./abi.json");'), ['json-attribute']);
  assert.deepEqual(scan('await import("./abi.json", { with: { type: "json" } });'), []);
});

test('a file that does not exist is reported', () => {
  assert.equal(scanPackage(fixture({ 'lib/index.js': 'export * from "./gone.js";' })).problems[0].problem, 'not-found');
});

test('commented-out imports and import-like strings are ignored', () => {
  const found = listImports('// import a from "./a"\n/* import b from "./b" */\nconst u = "https://x"; import c from "./c.js";\n');
  assert.deepEqual(found.map((f) => [f.specifier, f.line]), [['./c.js', 3]]);
});

test('side-effect, re-export and dynamic imports are found', () => {
  const found = listImports('import "./a";\nexport * from "./b";\nconst x = await import("./c");\nimport d, { e } from "./d";');
  assert.deepEqual(found.map((f) => f.specifier), ['./a', './b', './c', './d']);
});

test('CommonJS packages are not scanned', () => {
  assert.deepEqual(scanPackage(fixture({ 'lib/index.js': 'require("./a")' }, { type: 'commonjs' })).problems, []);
});

test('the scan agrees with what Node really does', async () => {
  const cases = [
    { 'lib/index.js': 'export * from "./d";', 'lib/d/index.js': 'export const a = 1;' },
    { 'lib/index.js': 'export * from "./d";', 'lib/d.js': 'export const a = 1;' },
    { 'lib/index.js': 'import a from "./d.json"; export { a };', 'lib/d.json': '[]' },
    { 'lib/index.js': 'import a from "./d.json" with { type: "json" }; export { a };', 'lib/d.json': '[]' },
    { 'lib/index.js': 'import a from "./d.json" assert { type: "json" }; export { a };', 'lib/d.json': '[]' },
    { 'lib/index.js': 'export * from "./d/index.js";', 'lib/d/index.js': 'export const a = 1;' },
  ];
  for (const files of cases) {
    const host = fixture({}, { name: 'host' });
    for (const [name, body] of Object.entries({ 'package.json': '{"name":"x","version":"1.0.0","type":"module","main":"lib/index.js"}', ...files })) {
      const p = join(host, 'node_modules/x', name);
      mkdirSync(dirname(p), { recursive: true });
      writeFileSync(p, body);
    }
    const real = await tryImport(host, 'x');
    assert.equal(real.ok, scanPackage(join(host, 'node_modules/x')).problems.length === 0);
  }
});

test('package names are validated', () => {
  assert.deepEqual(parseSpec('@curvefi/api@2.7.1'), { name: '@curvefi/api', range: '2.7.1' });
  assert.deepEqual(parseSpec('@curvefi/api'), { name: '@curvefi/api', range: 'latest' });
  for (const bad of ['--global', '../x', 'a b', '@curvefi/api@$(id)']) assert.throws(() => parseSpec(bad));
});

test('Node errors are summarised', () => {
  const r = summariseError("node:internal\n    throw x\n\nError [ERR_X]: Directory import 'a'\n    at y {\n  code: 'ERR_X'\n}");
  assert.deepEqual(r, { code: 'ERR_X', message: "Error [ERR_X]: Directory import 'a'" });
});

test('exit codes: 0 clean, 1 broken, 2 the check itself failed', () => {
  const clean = fixture({ 'lib/index.js': 'export const a = 1;' });
  const broken = fixture({ 'lib/index.js': 'export * from "./a";', 'lib/a.js': '' });
  assert.equal(cli('--dir', clean).status, 0);
  assert.equal(cli('--dir', broken).status, 1);
  assert.equal(cli('--dir', join(clean, 'nope')).status, 2);
  assert.equal(cli('--bogus').status, 2);
});

test('repair corrects every path the scan reports, and Node then accepts the package', async () => {
  const host = fixture({
    'node_modules/x/package.json': '{"name":"x","version":"1.0.0","type":"module","main":"lib/index.js"}',
    'node_modules/x/lib/index.js': 'export { M } from "./v1"; export { N } from \'./v1\';\nexport * from "./a";',
    'node_modules/x/lib/a.js': 'export const A = "./v1";',
    'node_modules/x/lib/v1/index.js': 'export const M = 1, N = 2;',
  });
  assert.equal((await tryImport(host, 'x')).ok, false);
  repairPackage(join(host, 'node_modules/x'));
  assert.deepEqual(scanPackage(join(host, 'node_modules/x')).problems, []);
  assert.deepEqual((await tryImport(host, 'x')).exports, ['A', 'M', 'N']);
});

test('compare reports same, different and error, and retries a mismatch', async () => {
  let n = 0;
  const r = await compare(
    [
      { name: 'equal', library: async () => '1.50', contract: async () => '1.5' },
      { name: 'new block', library: async () => (n++ ? 2 : 1), contract: async () => 2 },
      { name: 'wrong', library: async () => 1, contract: async () => 2 },
      { name: 'throws', library: async () => { throw new Error('boom'); }, contract: async () => 2 },
    ],
    { wait: 0 },
  );
  assert.deepEqual(r.map((x) => x.status), ['same', 'same', 'different', 'error']);
  assert.equal(r[3].actual, 'boom');
});

test('compare stops when the contract read itself fails', async () => {
  await assert.rejects(compare([{ name: 'x', library: async () => 1, contract: async () => { throw new Error('rpc'); } }]));
});

test('missingMethods lists README calls that the object does not have', () => {
  const md = 'await market.stats.rates();\nmarket.gone(1); market.gone(2); market.old.path (); other.market2.x(); market.id;';
  assert.deepEqual(missingMethods(md, 'market', { id: 'x', stats: { rates() {} } }), { total: 3, missing: ['gone', 'old.path'] });
});
