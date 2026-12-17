/**
 * Levenshtein Distance & Fuzzy String Matcher
 */

export function levenshteinDistance(a: string, b: string): number {
  const an = a ? a.length : 0;
  const bn = b ? b.length : 0;
  if (an === 0) return bn;
  if (bn === 0) return an;

  const matrix: number[][] = [];
  for (let i = 0; i <= bn; i++) {
    matrix[i] = [i];
  }
  for (let j = 0; j <= an; j++) {
    matrix[0][j] = j;
  }

  for (let i = 1; i <= bn; i++) {
    for (let j = 1; j <= an; j++) {
      if (b.charAt(i - 1) === a.charAt(j - 1)) {
        matrix[i][j] = matrix[i - 1][j - 1];
      } else {
        matrix[i][j] = Math.min(
          matrix[i - 1][j - 1] + 1, // substitution
          Math.min(
            matrix[i][j - 1] + 1,     // insertion
            matrix[i - 1][j] + 1      // deletion
          )
        );
      }
    }
  }

  return matrix[bn][an];
}

export function similarity(s1: string, s2: string): number {
  let longer = s1.toLowerCase().trim();
  let shorter = s2.toLowerCase().trim();
  if (longer.length < shorter.length) {
    const tmp = longer;
    longer = shorter;
    shorter = tmp;
  }
  const longerLength = longer.length;
  if (longerLength === 0) {
    return 1.0;
  }
  const distance = levenshteinDistance(longer, shorter);
  return (longerLength - distance) / longerLength;
}

// Clean common OCR artifacts from Warframe screenshots
export function cleanOcrText(text: string): string {
  let cleaned = text
    .replace(/[|\\[\](){}]/g, ' ')
    .replace(/blueprint/gi, 'Blueprint')
    .replace(/pr1me/gi, 'Prime')
    .replace(/chass1s/gi, 'Chassis')
    .replace(/neur0ptics/gi, 'Neuroptics')
    .replace(/syst3ms/gi, 'Systems')
    .replace(/\s+/g, ' ')
    .trim();

  // Normalize stylized Warframe font numbers in relic codes (e.g. "Neo NE Relic" -> "Neo N8 Relic")
  cleaned = cleaned.replace(/\b(Lith|Meso|Neo|Axi)\s+([A-Z])([A-Z0-9])\s*Relic\b/gi, (match, era, letter, digitOrChar) => {
    let digit = digitOrChar.toUpperCase();
    if (digit === 'E' || digit === 'B') digit = '8';
    else if (digit === 'T' || digit === 'I' || digit === 'L') digit = '7';
    else if (digit === 'Z') digit = '2';
    else if (digit === 'S') digit = '5';
    else if (digit === 'O') digit = '0';
    return `${era} ${letter}${digit} Relic`;
  });

  return cleaned;
}
