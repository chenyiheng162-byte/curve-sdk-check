// Which methods in a README's examples no longer exist on the object?
// Finds calls written as `<variable>.a.b(` and looks each path up. Nothing is called.
export function missingMethods(markdown, variable, object) {
  const calls = new RegExp(`\\b${variable}\\.([\\w.]+)\\s*\\(`, 'g');
  const paths = [...new Set([...markdown.matchAll(calls)].map((m) => m[1]))];
  const exists = (path) => typeof path.split('.').reduce((o, key) => o?.[key], object) === 'function';
  return { total: paths.length, missing: paths.filter((p) => !exists(p)) };
}
