# curve-sdk-check

Two checks for the published `@curvefi/*` npm packages in plain Node.js:

1. **Does it load?** `bin/cli.js` imports each package. When one fails, it prints every import that Node refuses, with the file, line and corrected path.
2. **Do documented calls work?** `bin/reads.js` runs a few documented read-only calls against Ethereum mainnet and compares each result with the same value read from the contract. It also lists methods in the `llamalend-api` README that no longer exist.

It needs Node 20 or later and npm, and has no dependencies of its own.

## Why

`@curvefi/llamalend-api@2.7.9`, published on 23 December 2026, fails on the first line of a Node script:

```
$ node --input-type=module -e "await import('@curvefi/llamalend-api')"
Error [ERR_UNSUPPORTED_DIR_IMPORT]: Directory import '.../lib/lendMarkets/modules/v1' is not supported
```

Bundlers such as Vite resolve these paths themselves, so a web app built on the package can work while a bot, script or backend cannot start. The problem was first reported by trackoor in [curve-llamalend.js#154](https://github.com/curvefi/curve-llamalend.js/issues/154).

`patches/llamalend-node-imports.patch` corrects the import paths in the source. The `upstream-fix` CI job builds curve-llamalend.js with and without it and imports each build in Node.

On 25 December 2026 Beehtrix opened [curve-llamalend.js#165](https://github.com/curvefi/curve-llamalend.js/pull/165) with the same source changes; it compiles to identical files. Please use that pull request; the patch here is only for the CI job.

## Use

```
node bin/cli.js                                  # latest api, llamalend-api and stablecoin-api
node bin/cli.js @curvefi/llamalend-api@2.7.1     # one version
node bin/cli.js --dir ../curve-llamalend.js      # a package you have just built; static scan only
node bin/reads.js                                # documented calls against mainnet; ETH_RPC_URL is optional
```

For `bin/cli.js`, add `--all` for the full list of imports or `--json` for machine-readable output.

Exit codes for both: `0` everything passed, `1` a package or call failed, `2` the check itself failed (for example, npm or the RPC endpoint was unreachable).

## Results on 24 December 2026 (UTC), Node 26.15.1

| Package | Imports in Node | Imports to fix |
|---|---|---|
| `@curvefi/api@2.72.18` | yes | 0 |
| `@curvefi/llamalend-api@2.7.9` | no | 36 |
| `@curvefi/stablecoin-api@1.6.0` | yes | 0 (CommonJS, not scanned) |
| `@curvefi/lending-api@2.6.0` (last published May 2025) | no | 17 |

The static scan also found at least one import that Node refuses in each of the 98 `llamalend-api` releases from 1.0.31 (16 September 2025) to 2.7.9. I ran the import itself for four of them: 1.0.31, 1.1.13, 2.0.0 and 2.7.9. All four failed. The reason differs between releases: a missing extension, a JSON import without an attribute, or a directory import.

### Documented calls

| Package | Call | Result |
|---|---|---|
| `@curvefi/api@2.72.18` | `getPool('3pool').swapExpected('DAI', 'USDC', 1000)` | same as `get_dy` |
| | `getPool('3pool').stats.underlyingBalances()` | same as `balances(0)` for the first coin |
| `@curvefi/llamalend-api@2.7.9` | `stats.rates()` | **throws** `invalid BigNumberish value` |
| | `stats.rates(false)` | same as the AMM's `rate()` |
| | `stats.totalDebt(false, false)` | same as `total_debt()` |
| | `userPosition.userState(borrower)` | debt same as `debt(borrower)` |
| | `userPosition.userHealth(true, borrower)` | same as `health(borrower, true)` |

`llamalend-api` cannot be imported as published, so `bin/reads.js` first corrects its import paths in a temporary copy. The lending calls use `one-way-market-0`, the market in the README.

**README examples:** 70 of the 186 `lendMarket` methods used in the `llamalend-api` README do not exist on that market in 2.7.9. For example, `lendMarket.userState()` is now `lendMarket.userPosition.userState()`. The package's `docs/MIGRATION.md` lists the new location of 69 of them; the other, `repayFutureLeverage`, appears there only as a new method.

`stats.rates()` is written exactly that way in the README. Its first argument defaults to `true`, which reads only from an in-memory cache, and nothing fills that cache in a new process. `stats.rates(false)` reads the contract and works.

`patches/llamalend-stats-empty-cache.patch` makes the stats calls read the contract when the cache is empty.

## How it works

1. It installs the package into a temporary folder with `--ignore-scripts`.
2. It reads the entry file and follows every relative import without running any package code. It reports directory imports, missing file extensions, JSON imports without `with { type: 'json' }`, and the removed `assert { ... }` syntax.
3. It imports the package in a separate Node process. This step does run the package's own top-level code.

## Limits

- `bin/reads.js` covers seven calls on one pool and one lending market. It checks README method names on that market only, by name and not by calling them. It never sends a transaction.
- It reads the latest block. If a new block lands between the two reads the values can differ, so a mismatch is retried twice before it is reported.
- The scan finds imports with a pattern, not a full JavaScript parser, and does not follow imports into dependencies. For published packages, the real import in step 3 decides the result.
- It does not check TypeScript declaration files.

This is an independent project, not an official Curve tool. It was written with an AI coding assistant (Claude). MIT licence.
