// Reserve 512 bytes of the 8000-byte target for the endpoint, select and filters.
const LIST_BUDGET = 8000 - 512;

export function groupAssetLookupPaths(paths: string[]): string[][] {
  const groups: string[][] = [];
  let group: string[] = [];
  let size = 0;
  for (const path of new Set(paths)) {
    // URLSearchParams uses the same form encoding as the REST client. Budget
    // quotes for every value and a separator even for the final value.
    const cost = new URLSearchParams([["", `"${path}",`]]).toString().length - 1;
    if (cost > LIST_BUDGET) continue;
    if (size + cost > LIST_BUDGET) {
      groups.push(group);
      group = [];
      size = 0;
    }
    group.push(path);
    size += cost;
  }
  if (group.length) groups.push(group);
  return groups;
}
