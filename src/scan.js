// Static scan: follow relative imports from a package's entry file and report
// every specifier that Node's ESM resolver refuses. No package code is run.
import { existsSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const isFile = (p) => existsSync(p) && statSync(p).isFile();
const isDir = (p) => existsSync(p) && statSync(p).isDirectory();

// Blank out comments, keeping line breaks, so that commented-out imports are
// ignored. Strings are matched first so that "https://..." survives.
export function stripComments(source) {
  return source.replace(
    /("(?:\\[^]|[^"\\\n])*"|'(?:\\[^]|[^'\\\n])*'|`(?:\\[^]|[^`\\])*`)|\/\*[^]*?\*\/|\/\/[^\n]*/g,
    (match, string) => string ?? match.replace(/[^\n]/g, ' '),
  );
}

const IMPORT =
  /(?:^|[;}\n])\s*(?:import|export)\s*(?:type\s+)?(?:[\w$*{}\s,]+?\s*from\s*)?(["'])([^"'\n]+)\1(?:\s*(assert|with)\s*\{)?|\bimport\s*\(\s*(["'])([^"'\n]+)\4(\s*,)?/g;

export function listImports(source) {
  const text = stripComments(source);
  const found = [];
  for (const m of text.matchAll(IMPORT)) {
    const specifier = m[2] ?? m[5];
    const at = m.index + m[0].indexOf(specifier);
    found.push({
      specifier,
      line: text.slice(0, at).split('\n').length,
      assertSyntax: m[3] === 'assert',
      hasAttributes: Boolean(m[3] ?? m[6]),
    });
  }
  return found;
}

// Returns { file } when Node can resolve the specifier, else { problem, fix }.
export function resolveRelative(fromFile, specifier) {
  const target = resolve(dirname(fromFile), specifier);
  if (isFile(target)) return { file: target };
  for (const ext of ['.js', '.mjs', '.cjs', '.json']) {
    if (isFile(target + ext)) {
      return { problem: 'missing-extension', fix: specifier + ext, file: target + ext };
    }
  }
  if (isDir(target)) {
    const index = join(target, 'index.js');
    if (isFile(index)) {
      return { problem: 'directory-import', fix: `${specifier.replace(/\/$/, '')}/index.js`, file: index };
    }
  }
  return { problem: 'not-found' };
}

// Entry points of the kinds the Curve packages use: "exports" as a string or
// with import/default conditions, then "main", then index.js.
export function entryFile(packageDir) {
  const pkg = JSON.parse(readFileSync(join(packageDir, 'package.json'), 'utf8'));
  const pick = (e) => (e && typeof e === 'object' ? pick(e['.'] ?? e.import ?? e.node ?? e.default) : e);
  const entry = pick(pkg.exports) ?? pkg.main ?? 'index.js';
  const resolved = resolveRelative(join(packageDir, 'package.json'), entry.startsWith('.') ? entry : `./${entry}`);
  return { file: resolved.file, isModule: pkg.type === 'module' || /\.mjs$/.test(entry), version: pkg.version };
}

export function scanPackage(packageDir) {
  const root = resolve(packageDir);
  const { file, isModule, version } = entryFile(root);
  if (!file) return { version, isModule, files: 0, problems: [{ problem: 'no-entry' }] };
  if (!isModule) return { version, isModule, files: 0, problems: [] }; // CommonJS resolves these itself

  const problems = [];
  const seen = new Set([file]);
  const queue = [file];
  while (queue.length) {
    const current = queue.pop();
    if (!/\.m?js$/.test(current)) continue;
    for (const { specifier, line, assertSyntax, hasAttributes } of listImports(readFileSync(current, 'utf8'))) {
      const where = { file: relative(root, current), line, specifier };
      // `import x from "y" assert {...}` was removed in Node 22; `with` replaced it.
      if (assertSyntax) problems.push({ ...where, problem: 'assert-syntax', fix: 'use `with` instead of `assert`' });
      // Node only loads JSON when the import says `with { type: 'json' }`.
      else if (specifier.endsWith('.json') && !hasAttributes) {
        problems.push({ ...where, problem: 'json-attribute', fix: "add with { type: 'json' }" });
      }
      if (!specifier.startsWith('.')) continue;
      const r = resolveRelative(current, specifier);
      if (r.problem) problems.push({ ...where, problem: r.problem, fix: r.fix });
      if (r.file && !seen.has(r.file)) {
        seen.add(r.file);
        queue.push(r.file);
      }
    }
  }
  problems.sort((a, b) => a.file.localeCompare(b.file) || a.line - b.line);
  return { version, isModule, files: seen.size, problems };
}
