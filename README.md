# curve-sdk-check

Checks whether the published `@curvefi/*` npm packages can be imported in plain Node.js. When one cannot, it prints each import that Node refuses, with the file, line and corrected path.

It needs Node 20 or later and npm. It has no dependencies.

## Why

`@curvefi/llamalend-api@2.7.9`, published on 23 December 2026, fails on the first line of a Node script:

```
$ node --input-type=module -e "await import('@curvefi/llamalend-api')"
Error [ERR_UNSUPPORTED_DIR_IMPORT]: Directory import '.../lib/lendMarkets/modules/v1' is not supported
```

Bundlers such as Vite resolve these paths themselves, so a web app built on the package can work while a bot, script or backend cannot start. The problem was first reported by trackoor in [curve-llamalend.js#154](https://github.com/curvefi/curve-llamalend.js/issues/154).

## Use

```
node bin/cli.js                                  # latest api, llamalend-api and stablecoin-api
node bin/cli.js @curvefi/llamalend-api@2.7.1     # one version
node bin/cli.js --dir ../curve-llamalend.js      # a package you have just built; static scan only
```

Add `--all` for the full list of imports or `--json` for machine-readable output.

Exit codes: `0` everything imports, `1` at least one package does not, `2` the check itself failed (for example, npm was unreachable).

## Results on 24 December 2026 (UTC), Node 26.15.1

| Package | Imports in Node | Imports to fix |
|---|---|---|
| `@curvefi/api@2.72.18` | yes | 0 |
| `@curvefi/llamalend-api@2.7.9` | no | 36 |
| `@curvefi/stablecoin-api@1.6.0` | yes | 0 (CommonJS, not scanned) |
| `@curvefi/lending-api@2.6.0` (last published May 2025) | no | 17 |

The static scan also found at least one import that Node refuses in each of the 98 `llamalend-api` releases from 1.0.31 (16 September 2025) to 2.7.9. I ran the import itself for three of them: 1.1.13, 2.0.0 and 2.7.9. All three failed.

## How it works

1. It installs the package into a temporary folder with `--ignore-scripts`.
2. It reads the entry file and follows every relative import without running any package code. It reports directory imports, missing file extensions, JSON imports without `with { type: 'json' }`, and the removed `assert { ... }` syntax.
3. It imports the package in a separate Node process. This step does run the package's own top-level code.

## Limits

- It checks that a package loads. It does not call an RPC endpoint or test any Curve calculation.
- The scan finds imports with a pattern, not a full JavaScript parser, and does not follow imports into dependencies. The real import in step 3 decides the result.
- It does not check TypeScript declaration files.

This is an independent project, not an official Curve tool. It was written with an AI coding assistant (Claude). MIT licence.
