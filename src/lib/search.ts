/**
 * Wild search: every query word must hit the name somehow, in any order.
 *  - "hyd neu"      → Hydroid Prime Neuroptics (word prefixes)
 *  - "neo*relic"    → Neo N8 Relic (`*` / `?` wildcards)
 *  - "hydrid"       → Hydroid (subsequence / one typo)
 * Returns 0 for no match, higher is better.
 */
export function wildScore(name: string, query: string): number {
  const target = name.toLowerCase();
  const q = query.toLowerCase().trim();
  if (!q) return 1;
  if (target === q) return 1000;

  if (/[*?]/.test(q)) {
    const pattern = q
      .split(/\s+/)
      .map(part => part.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.'))
      .join('.*');
    return new RegExp(pattern).test(target) ? 300 - target.length : 0;
  }

  const words = target.split(/[^a-z0-9]+/).filter(Boolean);
  let score = target.startsWith(q) ? 400 : target.includes(q) ? 250 : 0;

  for (const token of q.split(/\s+/)) {
    if (words.some(w => w === token)) score += 60;
    else if (words.some(w => w.startsWith(token))) score += 40;
    else if (target.includes(token)) score += 25;
    else if (token.length >= 4 && words.some(w => isSubsequence(token, w) || withinOneEdit(token, w.slice(0, token.length + 1)))) score += 10;
    else return 0;
  }
  return score - target.length * 0.5;
}

export function wildSearch<T>(items: T[], query: string, key: (item: T) => string, limit = 50): T[] {
  if (!query.trim()) return items.slice(0, limit);
  const scored: { item: T; score: number }[] = [];
  for (const item of items) {
    const score = wildScore(key(item), query);
    if (score > 0) scored.push({ item, score });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, limit).map(s => s.item);
}

function isSubsequence(needle: string, hay: string): boolean {
  let i = 0;
  for (const ch of hay) if (ch === needle[i]) i++;
  return i === needle.length;
}

function withinOneEdit(a: string, b: string): boolean {
  if (Math.abs(a.length - b.length) > 1) return false;
  let i = 0;
  let j = 0;
  let edits = 0;
  while (i < a.length && j < b.length) {
    if (a[i] === b[j]) {
      i++;
      j++;
      continue;
    }
    if (++edits > 1) return false;
    if (a.length > b.length) i++;
    else if (b.length > a.length) j++;
    else {
      i++;
      j++;
    }
  }
  return edits + (a.length - i) + (b.length - j) <= 1;
}
