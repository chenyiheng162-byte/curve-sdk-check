// Run each library call next to the same value read from the contract.
// A new block can land between the two reads, so a mismatch is retried.
export async function compare(checks, { tries = 3, wait = 4000 } = {}) {
  const results = [];
  for (const { name, library, contract } of checks) {
    let r;
    for (let i = 0; i < tries; i++) {
      if (i) await new Promise((done) => setTimeout(done, wait));
      const expected = String(await contract()); // an RPC failure here stops the run: it says nothing about Curve
      try {
        const actual = String(await library());
        r = { name, status: Number(actual) === Number(expected) ? 'same' : 'different', actual, expected };
      } catch (error) {
        r = { name, status: 'error', actual: error.shortMessage ?? error.message, expected };
      }
      if (r.status === 'same') break;
    }
    results.push(r);
  }
  return results;
}
