// Install one published version into a temporary folder (no install scripts)
// and import it in a separate Node process.
import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';
import { scanPackage } from './scan.js';

const run = promisify(execFile);

export function parseSpec(spec) {
  const m = /^(@\w[\w.-]*\/\w[\w.-]*|\w[\w.-]*)(?:@([\w^~][\w.^~+-]*))?$/.exec(spec);
  if (!m) throw new Error(`not a package name: ${spec}`);
  return { name: m[1], range: m[2] ?? 'latest' };
}

// The first "Error: ..." line, plus Node's error code when there is one.
export function summariseError(stderr) {
  const text = String(stderr);
  const code = /\bcode: '([A-Z_]+)'/.exec(text)?.[1] ?? null;
  const line = text.split('\n').find((l) => /^\s*(?:Uncaught )?\w*Error\b.*:/.test(l));
  return { code, message: (line ?? text.trim().split('\n').at(-1) ?? '').trim() };
}

export async function tryImport(cwd, name) {
  const script = `const m = await import(${JSON.stringify(name)});
    process.stdout.write(JSON.stringify(Object.keys(m).filter((k) => k !== 'module.exports')));
    process.exit(0);`;
  try {
    const { stdout } = await run(process.execPath, ['--input-type=module', '-e', script], { cwd, timeout: 60_000 });
    return { ok: true, exports: JSON.parse(stdout) };
  } catch (error) {
    if (error.killed) return { ok: false, code: 'TIMEOUT', message: 'import did not finish in 60 s' };
    return { ok: false, ...summariseError(error.stderr) };
  }
}

// Install a published version, hand its folder to `use`, then delete it.
export async function withInstalled(name, range, use) {
  const dir = await mkdtemp(join(tmpdir(), 'curve-sdk-check-'));
  try {
    await writeFile(join(dir, 'package.json'), '{"private":true,"type":"module"}');
    const npm = process.platform === 'win32' ? 'npm.cmd' : 'npm';
    await run(npm, ['install', '--ignore-scripts', '--no-audit', '--no-fund', '--no-package-lock', `${name}@${range}`], {
      cwd: dir,
      timeout: 180_000,
      maxBuffer: 16 * 1024 * 1024,
    });
    const packageDir = join(dir, 'node_modules', name);
    const { version } = JSON.parse(await readFile(join(packageDir, 'package.json'), 'utf8'));
    return await use(dir, packageDir, version);
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

export async function checkPublished(spec) {
  const { name, range } = parseSpec(spec);
  return withInstalled(name, range, async (dir, packageDir, version) => {
    const scan = scanPackage(packageDir);
    const result = await tryImport(dir, name);
    return { name, version, node: process.version, import: result, files: scan.files, problems: scan.problems };
  });
}
