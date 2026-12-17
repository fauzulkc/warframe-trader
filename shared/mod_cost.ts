// What it costs to rank a mod up, in Endo and credits.
//
// Both scale as 2^rank - 1 off a per-rarity base, so the last rank of a 10-rank
// mod costs as much as the nine before it. Antique mods ignore the usual
// x1/x2/x3/x4 rarity pattern and use their own bases.
//
//   Endo base    10 / 20 / 30 / 40      (antique: 160 / 320 / 480)
//   Credit base 483 / 966 / 1449 / 1932 (antique: 5000 / 10000 / 15000)
//
// This is the one copy. scripts/scan-mod-flips.mjs re-exports it, and the
// advisor uses it to check an upgrade against what the account can afford.

const RARITY_NUM: Record<string, number> = { common: 1, uncommon: 2, rare: 3, legendary: 4 };
const CREDIT_BASE: Record<string, number> = { common: 483, uncommon: 966, rare: 1449, legendary: 1932 };
const CREDIT_BASE_ANTIQUE: Record<string, number> = { common: 5000, uncommon: 10000, rare: 15000 };

/** Total Endo to take a mod from rank 0 to `rank`. */
export const fusionCost = (rarity: string | undefined, rank: number, antique = false): number =>
  (antique ? 160 : 10) * (RARITY_NUM[String(rarity).toLowerCase()] ?? 3) * (2 ** rank - 1);

/** Total Credits to take a mod from rank 0 to `rank`. */
export const creditCost = (rarity: string | undefined, rank: number, antique = false): number => {
  const r = String(rarity).toLowerCase();
  const base = antique ? (CREDIT_BASE_ANTIQUE[r] ?? 15000) : (CREDIT_BASE[r] ?? 1449);
  return base * (2 ** rank - 1);
};

/** Endo and credits to go from the rank you hold to the rank you want. */
export function rankUpCost(
  rarity: string | undefined,
  from: number,
  to: number,
  antique = false
): { endo: number; credits: number } {
  if (to <= from) return { endo: 0, credits: 0 };
  return {
    endo: fusionCost(rarity, to, antique) - fusionCost(rarity, from, antique),
    credits: creditCost(rarity, to, antique) - creditCost(rarity, from, antique)
  };
}

/** Antiques are flagged nowhere but the path, so the name is the only tell. */
export const isAntique = (uniqueName: string | undefined): boolean => /antique/i.test(uniqueName ?? '');

// ---------------------------------------------------------------------------
// Arcanes, which do not spend endo at all
// ---------------------------------------------------------------------------

/** Arcanes cap at rank 5, and every one in ARCANE_META follows that curve. */
export const ARCANE_MAX_RANK = 5;

/**
 * Copies consumed to hold an arcane at `rank`: 1, 3, 6, 10, 15, 21.
 *
 * Each rank costs one more copy than the last, so the totals are triangular.
 * The jump from rank 4 to rank 5 alone is six copies — most of the grind sits
 * in the last step, which is why a rank-0 arcane is not "nearly there".
 */
export const arcaneCopiesForRank = (rank: number): number => ((rank + 1) * (rank + 2)) / 2;

/** The best rank a pile of `copies` can be fused into. */
export function arcaneRankFromCopies(copies: number): number {
  let rank = 0;
  while (rank < ARCANE_MAX_RANK && arcaneCopiesForRank(rank + 1) <= copies) rank++;
  return rank;
}

/**
 * What an arcane holding is actually worth, from the two numbers the vault
 * gives: the best rank held and the total number of entries.
 *
 * A ranked arcane is one entry however many copies went into it, so the copies
 * already sunk into the best one have to be added back before the spares can
 * be counted against the next rank.
 */
export function arcaneProgress(
  bestRank: number,
  count: number
): { invested: number; spare: number; effective: number; reachable: number; toMax: number } {
  const invested = arcaneCopiesForRank(bestRank);
  const spare = Math.max(0, count - 1);
  const effective = invested + spare;
  return {
    invested,
    spare,
    effective,
    reachable: arcaneRankFromCopies(effective),
    toMax: Math.max(0, arcaneCopiesForRank(ARCANE_MAX_RANK) - effective)
  };
}

/**
 * The highest rank the account can actually pay for, given what it holds.
 * Ranks are bought one at a time, so a budget that stops short still buys the
 * ranks below it — which is the useful answer, not "you cannot afford this".
 */
export function affordableRank(
  rarity: string | undefined,
  from: number,
  max: number,
  endo: number,
  credits: number,
  antique = false
): number {
  let best = from;
  for (let rank = from + 1; rank <= max; rank++) {
    const cost = rankUpCost(rarity, from, rank, antique);
    if (cost.endo > endo || cost.credits > credits) break;
    best = rank;
  }
  return best;
}
