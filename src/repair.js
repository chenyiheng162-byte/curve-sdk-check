// Rewrite the relative import paths that Node refuses, in a package on disk.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { scanPackage } from './scan.js';

const PATH_PROBLEMS = new Set(['missing-extension', 'directory-import']);

export function repairPackage(packageDir) {
  const todo = scanPackage(packageDir).problems.filter((p) => PATH_PROBLEMS.has(p.problem));
  for (const { file, line, specifier, fix } of todo) {
    const path = join(packageDir, file);
    const lines = readFileSync(path, 'utf8').split('\n');
    for (const quote of ['"', "'"]) {
      lines[line - 1] = lines[line - 1].replace(quote + specifier + quote, () => quote + fix + quote);
    }
    writeFileSync(path, lines.join('\n'));
  }
  return todo.length;
}
