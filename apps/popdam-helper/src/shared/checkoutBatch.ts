/** Each token remains single-use and is checked against the signed-in user by the API. */
export function parseCheckoutBatch(value: string): string[] | null {
  const tokens = value.split(",");
  return tokens.length <= 50 && new Set(tokens).size === tokens.length &&
    tokens.every((token) => /^[a-f0-9]{32}$/.test(token)) ? tokens : null;
}

/** Attempt every file even when an earlier file is locked or unavailable. */
export async function checkoutBatch<Claim>(
  tokens: string[],
  claim: (token: string) => Promise<Claim>,
  complete: (claimed: Claim) => Promise<unknown>,
): Promise<void> {
  const claims: Claim[] = [];
  const failures: string[] = [];
  // Claim every token while it is fresh, before any file copy can delay the rest.
  for (const token of tokens) {
    try { claims.push(await claim(token)); }
    catch (error) { failures.push(error instanceof Error ? error.message : String(error)); }
  }
  for (const claimed of claims) {
    try { await complete(claimed); }
    catch (error) { failures.push(error instanceof Error ? error.message : String(error)); }
  }
  if (failures.length) throw new Error(`${failures.length} file(s) could not be checked out: ${failures[0]}`);
}
