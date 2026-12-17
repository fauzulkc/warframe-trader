/**
 * Rank of a mod or arcane from OCR text near its card. Players trade mods at
 * rank 0 or at max rank, and warframe.market prices them separately, so the
 * rank is part of the item's identity in the vault.
 *
 * Recognises "R10", "Rank 3", "RANK 3/10", "10/10", "[5]" and "MAX"/"MAXED".
 * Returns 0 when nothing is printed: an unranked card shows no number.
 */
export function parseModRank(text: string, maxRank: number): number {
  if (!maxRank) return 0;
  const t = text.replace(/[|Il](?=\d)/g, '1').replace(/O(?=\d)|(?<=\d)O/g, '0');

  if (/\bmax(?:ed)?\b/i.test(t)) return maxRank;

  const fraction = t.match(/\b(\d{1,2})\s*\/\s*(\d{1,2})\b/);
  if (fraction && Number(fraction[2]) === maxRank) return clamp(Number(fraction[1]), maxRank);

  const labelled = t.match(/\b(?:rank|r)\s*[:.]?\s*(\d{1,2})\b/i) ?? t.match(/\[(\d{1,2})\]/);
  if (labelled) return clamp(Number(labelled[1]), maxRank);

  return 0;
}

const clamp = (n: number, max: number) => (Number.isFinite(n) ? Math.max(0, Math.min(max, n)) : 0);

/** Trade-chat label: "R0", "R7", or "max" at max rank. */
export function rankLabel(rank: number | undefined, maxRank: number | undefined): string {
  if (!maxRank) return '';
  const r = rank ?? 0;
  return r >= maxRank ? 'max' : `R${r}`;
}
