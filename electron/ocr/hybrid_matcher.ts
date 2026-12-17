import { loadCatalogItems } from './catalog_data';
import type { CatalogItem } from './catalog';

export interface ScoredMatch {
  item: CatalogItem;
  canonicalSlug: string;
  marketSlug: string;
  score: number;
  lexicalScore: number;
  vectorScore: number;
  matchedName: string;
}

export const GENERIC_COMPONENT_TOKENS = new Set([
  'prime', 'systems', 'chassis', 'neuroptics', 'blueprint', 'blueprints',
  'barrel', 'receiver', 'stock', 'blade', 'hilt', 'handle', 'grip', 'string',
  'limb', 'guard', 'link', 'disc', 'gauntlet', 'chain', 'ornament', 'stars',
  'head', 'pouch', 'carapace', 'cerebrum', 'motor', 'casing', 'component'
]);

export function normalizeText(s: string): string {
  return s
    .toLowerCase()
    // Unicode quotes, smart quotes, backticks
    .replace(/[\u2018\u2019\u201A\u201B\u201C\u201D\u201E\u201F\u0022\u0027\u0060\u00B4\u00AB\u00BB"']/g, ' ')
    // Normalize & to and
    .replace(/&/g, ' and ')
    // Unicode symbols, bullets, brackets
    .replace(/[~|•—\-_.,;:()\[\]{}<>/\\¥®©>+]+/g, ' ')
    // Strip quantity and rank markers like [30], (30), x2, 2x, [26], 30]
    .replace(/\b\d+\s*x\b/gi, ' ')
    .replace(/\bx\s*\d+\b/gi, ' ')
    .replace(/\b(rank\s*)?\d{1,2}\b/gi, ' ')
    .replace(/\[\d+\]|\(\d+\)|\b\d+\]/g, ' ')
    // Common OCR digit/glyph confusions inside words
    .replace(/(?<=[a-z])0(?=[a-z])/g, 'o')
    .replace(/(?<=[a-z])1(?=[a-z])/g, 'i')
    .replace(/(?<=[a-z])3(?=[a-z])/g, 'e')
    .replace(/(?<=[a-z])4(?=[a-z])/g, 'a')
    .replace(/(?<=[a-z])5(?=[a-z])/g, 's')
    .replace(/(^|\s)2(?=[a-z])/g, '$1z')
    .replace(/\bg4lvanized\b/g, 'galvanized')
    .replace(/\bpr[il1]me\b/g, 'prime')
    .replace(/\bbluepr[il1]nt\b/g, 'blueprint')
    .replace(/\bsyst[e3]ms\b/g, 'systems')
    .replace(/\bchass[il1]s\b/g, 'chassis')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinRatio(a: string, b: string): number {
  if (a === b) return 1.0;
  const maxLen = Math.max(a.length, b.length);
  if (maxLen === 0) return 1.0;
  let prev = new Array(b.length + 1);
  let curr = new Array(b.length + 1);
  for (let j = 0; j <= b.length; j++) prev[j] = j;
  for (let i = 1; i <= a.length; i++) {
    curr[0] = i;
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    [prev, curr] = [curr, prev];
  }
  return 1 - prev[b.length] / maxLen;
}

/**
 * Trigram character vector representation for dense/sparse vector similarity
 */
function toTrigramVector(s: string): Map<string, number> {
  const padded = `  ${s} `;
  const counts = new Map<string, number>();
  for (let i = 0; i < padded.length - 2; i++) {
    const gram = padded.slice(i, i + 3);
    counts.set(gram, (counts.get(gram) || 0) + 1);
  }

  // Normalize vector to unit length (L2 norm)
  let sumSq = 0;
  for (const count of counts.values()) {
    sumSq += count * count;
  }
  const norm = Math.sqrt(sumSq) || 1;
  const unitVector = new Map<string, number>();
  for (const [gram, count] of counts.entries()) {
    unitVector.set(gram, count / norm);
  }
  return unitVector;
}

/**
 * Fast cosine similarity between two unit vectors
 */
function cosineSimilarity(v1: Map<string, number>, v2: Map<string, number>): number {
  let dotProduct = 0;
  const [smaller, larger] = v1.size < v2.size ? [v1, v2] : [v2, v1];
  for (const [gram, weight] of smaller.entries()) {
    const w2 = larger.get(gram);
    if (w2) {
      dotProduct += weight * w2;
    }
  }
  return dotProduct;
}

export class HybridCatalogIndex {
  private items: CatalogItem[] = [];
  private normalizedNames: string[] = [];
  private itemVectors: Map<string, number>[] = [];
  private exactMap = new Map<string, number>();
  private invertedTokenIndex = new Map<string, Set<number>>();
  private invertedTrigramIndex = new Map<string, number[]>();
  private initialized = false;

  constructor() {
    this.buildIndex();
  }

  private buildIndex() {
    if (this.initialized) return;

    try {
      const rawItems = loadCatalogItems();
      const indexedSlugs = new Set<string>();

      for (const item of rawItems) {
        if (!item || !item.name) continue;

        // Skip non-inventory/non-tradable entities (star chart mission nodes, quests, enemies)
        if (item.category === 'Node' || item.type === 'Node' || item.category === 'Quests' || item.category === 'Enemy') {
          continue;
        }

        const baseSlug = item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
        if (!indexedSlugs.has(baseSlug)) {
          indexedSlugs.add(baseSlug);
          this.addItem(item);
        }

        // Subcomponents for Prime Sets
        if (item.name.includes('Prime') && Array.isArray(item.components)) {
          for (const comp of item.components) {
            if (!comp.name || ['Orokin Cell', 'Argon Crystal', 'Tellurium', 'Nitain Extract', 'Forma'].includes(comp.name)) {
              continue;
            }
            const fullName = comp.name.includes(item.name) ? comp.name : `${item.name} ${comp.name}`;
            const compSlug = fullName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
            if (!indexedSlugs.has(compSlug)) {
              indexedSlugs.add(compSlug);
              this.addItem({
                uniqueName: `${item.uniqueName}/${comp.name}`,
                name: fullName,
                category: item.category,
                ducats: comp.ducats,
                vaulted: item.vaulted,
                masteryReq: item.masteryReq,
                tradable: true
              });
              // Also add explicit blueprint variant
              if (!fullName.toLowerCase().endsWith('blueprint')) {
                this.addItem({
                  uniqueName: `${item.uniqueName}/${comp.name}/blueprint`,
                  name: `${fullName} Blueprint`,
                  category: item.category,
                  ducats: comp.ducats,
                  vaulted: item.vaulted,
                  masteryReq: item.masteryReq,
                  tradable: true
                });
              }
            }
          }
        }
      }

      this.initialized = true;
      console.log(`[HybridCatalogIndex] Indexed ${this.items.length} canonical Warframe items.`);
    } catch (err) {
      console.error('[HybridCatalogIndex] Initialization error:', err);
    }
  }

  private addItem(item: CatalogItem) {
    const idx = this.items.length;
    this.items.push(item);

    const norm = normalizeText(item.name);
    this.normalizedNames.push(norm);

    // Exact Map
    this.exactMap.set(norm, idx);

    // Inverted Token Index (Lexical FTS)
    const tokens = norm.split(' ').filter(t => t.length > 1);
    for (const token of tokens) {
      if (!this.invertedTokenIndex.has(token)) {
        this.invertedTokenIndex.set(token, new Set<number>());
      }
      this.invertedTokenIndex.get(token)!.add(idx);
    }

    // Vector Embedding (Trigram Unit Vector) + Inverted Trigram Index
    const vector = toTrigramVector(norm);
    this.itemVectors.push(vector);

    for (const gram of vector.keys()) {
      if (!this.invertedTrigramIndex.has(gram)) {
        this.invertedTrigramIndex.set(gram, []);
      }
      this.invertedTrigramIndex.get(gram)!.push(idx);
    }
  }

  /**
   * Hybrid query combining Lexical Inverted Index and Vector Cosine Similarity
   */
  public query(rawQuery: string, minScore: number = 0.70): ScoredMatch | null {
    const normQuery = normalizeText(rawQuery);
    if (normQuery.length < 3) return null;

    // 1. Exact Lexical Hit (Sub-microsecond fast path)
    const exactIdx = this.exactMap.get(normQuery);
    if (exactIdx !== undefined) {
      const item = this.items[exactIdx];
      return {
        item,
        canonicalSlug: item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
        marketSlug: this.toMarketSlug(item.name),
        score: 1.0,
        lexicalScore: 1.0,
        vectorScore: 1.0,
        matchedName: item.name
      };
    }

    // 2. Candidate Filtering via Hybrid Lexical + Trigram Inverted Index
    const queryTokens = normQuery.split(' ').filter(t => t.length > 1);
    // If all tokens are <= 2 characters (e.g. "te he"), it is OCR fragment noise, not an item query
    if (queryTokens.length === 0 || queryTokens.every(t => t.length <= 2)) {
      return null;
    }
    const candidateHits = new Map<number, number>();

    // A. Lexical token hits (high weight)
    for (const token of queryTokens) {
      const hits = this.invertedTokenIndex.get(token);
      if (hits) {
        for (const idx of hits) {
          candidateHits.set(idx, (candidateHits.get(idx) || 0) + 3.0);
        }
      }
    }

    // B. Trigram vector hits (handles typos, dropped letters, font glitches)
    const queryVector = toTrigramVector(normQuery);
    for (const gram of queryVector.keys()) {
      const hits = this.invertedTrigramIndex.get(gram);
      if (hits) {
        for (const idx of hits) {
          candidateHits.set(idx, (candidateHits.get(idx) || 0) + 1.0);
        }
      }
    }

    // Rank candidates by combined overlap and evaluate top 40
    const candidatesToScore = Array.from(candidateHits.entries())
      .sort((a, b) => b[1] - a[1])
      .slice(0, 40)
      .map(entry => entry[0]);

    let bestMatch: ScoredMatch | null = null;
    let highestScore = 0;

    for (const idx of candidatesToScore) {
      const item = this.items[idx];
      const itemNorm = this.normalizedNames[idx];
      const itemVector = this.itemVectors[idx];

      // Vector Cosine Similarity
      const vectorScore = cosineSimilarity(queryVector, itemVector);

      // Lexical Token Overlap Score
      const itemTokens = itemNorm.split(' ');

      // 1. Component alignment check:
      // If query mentions a specific component (e.g. 'neuro', 'neuroptics', 'systems', 'chassis', 'blueprint')
      // candidate item must also have that component!
      const queryHasComponent = queryTokens.some(qt => 
        /^(neuro|neuroptics|systems|chassis|blueprint|blade|barrel|receiver|stock|hilt|handle)$/.test(qt) ||
        (qt.length >= 4 && 'neuroptics'.startsWith(qt))
      );
      const itemHasComponent = itemTokens.some(it => 
        /^(neuroptics|systems|chassis|blueprint|blade|barrel|receiver|stock|hilt|handle)$/.test(it)
      );
      if (queryHasComponent && !itemHasComponent) {
        // Query has component keyword (e.g. ROID PRIME NEURO), do not match parent suit (Hydroid Prime)
        continue;
      }

      // 2. Base Name Specificity Check:
      // If item is a multi-word component (e.g. "Protea Prime Systems"),
      // the specific base name (non-generic token) MUST be matched in queryTokens!
      const specificTokens = itemTokens.filter(t => !GENERIC_COMPONENT_TOKENS.has(t));
      if (specificTokens.length > 0 && itemTokens.length >= 2) {
        let hasSpecificMatch = false;
        for (const st of specificTokens) {
          if (st.length <= 2) continue;
          for (const qt of queryTokens) {
            if (qt.length <= 2) continue;
            if (qt === st || levenshteinRatio(qt, st) >= 0.72 || (Math.min(qt.length, st.length) >= 4 && (qt.startsWith(st) || st.startsWith(qt)))) {
              hasSpecificMatch = true;
              break;
            }
          }
          if (hasSpecificMatch) break;
        }
        if (!hasSpecificMatch) {
          // Reject match if base frame/weapon name is completely absent (e.g. "0 PRIME SYSTEMS" -> "Protea Prime Systems")
          continue;
        }
      }

      let sharedTokens = 0;
      for (const qt of queryTokens) {
        if (itemTokens.includes(qt)) {
          sharedTokens += 1.0;
        } else if (itemTokens.some(it => it.startsWith(qt) && qt.length >= 5)) {
          const matchingIt = itemTokens.find(it => it.startsWith(qt))!;
          sharedTokens += (qt.length / matchingIt.length) * 0.7;
        }
      }
      const lexicalScore = queryTokens.length > 0 ? sharedTokens / Math.max(queryTokens.length, itemTokens.length) : 0;

      // Hybrid Fusion Score: 40% lexical + 60% vector
      const hybridScore = 0.40 * lexicalScore + 0.60 * vectorScore;
      const editRatio = levenshteinRatio(normQuery, itemNorm);
      const fusedScore = Math.max(hybridScore, editRatio * 0.96, (hybridScore + editRatio) / 2);

      if (fusedScore > highestScore) {
        highestScore = fusedScore;
        bestMatch = {
          item,
          canonicalSlug: item.name.toLowerCase().replace(/[^a-z0-9]+/g, '_'),
          marketSlug: this.toMarketSlug(item.name),
          score: fusedScore,
          lexicalScore,
          vectorScore,
          matchedName: item.name
        };
      }
    }

    if (bestMatch) {
      // Disallow short noise matches (<= 3 chars) unless exact match
      if (normQuery.length <= 3 && bestMatch.score < 0.95) {
        return null;
      }
      // Require length proportion for 4-letter queries matching long items
      if (normQuery.length === 4 && bestMatch.item.name.length > 8 && bestMatch.score < 0.88) {
        return null;
      }
      if (bestMatch.score >= minScore) {
        return bestMatch;
      }
    }

    return null;
  }

  /**
   * Robust card-level retrieval handling leading/trailing OCR noise glyphs
   */
  public queryCardText(rawText: string, minScore: number = 0.65): ScoredMatch | null {
    const genericComponents = new Set(['chassis', 'neuroptics', 'systems', 'blueprint', 'prime', 'blade', 'receiver', 'hilt', 'stock', 'barrel', 'handle', 'wings', 'harness', 'stars', 'ornament', 'carapace', 'cerebrum']);

    // 1. Try full string match
    const fullMatch = this.query(rawText, minScore);
    if (fullMatch && fullMatch.score >= 0.85 && !genericComponents.has(fullMatch.canonicalSlug)) {
      return fullMatch;
    }

    const norm = normalizeText(rawText);
    const tokens = norm.split(' ').filter(t => t.length > 1);
    if (tokens.length <= 1) return fullMatch;

    let bestMatch: ScoredMatch | null = fullMatch && !genericComponents.has(fullMatch.canonicalSlug) ? fullMatch : null;
    let bestScore = bestMatch ? bestMatch.score : 0;

    // 2. Try sliding n-grams (sub-phrases) of length 4, 3, 2, 1
    for (let len = Math.min(tokens.length, 4); len >= 1; len--) {
      for (let i = 0; i <= tokens.length - len; i++) {
        const phrase = tokens.slice(i, i + len).join(' ');
        if (len === 1 && (phrase.length <= 3 || /^(ee|eee|fi|the|and|for|left|right|rush|all|rat|yes|no|nil|null)$/.test(phrase))) {
          continue;
        }
        const match = this.query(phrase, minScore);
        if (match) {
          // Never let a generic 1-word component override a multi-word part
          if (len === 1 && genericComponents.has(match.canonicalSlug)) {
            continue;
          }
          // Multi-word matches get significant preference over single-word matches
          const weightedScore = len >= 2 ? match.score * 1.15 : match.score;
          if (weightedScore > bestScore) {
            bestScore = weightedScore;
            bestMatch = match;
          }
        }
      }
    }

    return bestMatch;
  }

  /**
   * Deterministic resolution from canonical item name to Warframe Market URL slug
   */
  public toMarketSlug(itemName: string): string {
    let s = itemName
      .toLowerCase()
      .replace(/&/g, ' and ')
      .replace(/[^a-z0-9]+/g, '_')
      .replace(/^_+|_+$/g, '');

    // Components strip _blueprint (warframe.market convention)
    // e.g. "banshee_prime_chassis_blueprint" -> "banshee_prime_chassis"
    if (/(?:chassis|neuroptics|systems|harness|wings|barrel|receiver|stock|blade|handle|guard|hilt|grip|string|limbs|link|stars|ornament|carapace|cerebrum)_blueprint$/i.test(s)) {
      s = s.replace(/_blueprint$/, '');
    }

    // Bare prime warframe/weapon (e.g. "nova_prime") maps to "nova_prime_set" on market
    if (s.endsWith('_prime')) {
      s = `${s}_set`;
    }

    return s;
  }

  public get size(): number {
    return this.items.length;
  }
}

export const hybridIndex = new HybridCatalogIndex();
