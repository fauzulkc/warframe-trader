import fs from 'fs';
import path from 'path';
import Tesseract from 'tesseract.js';
import { catalog } from '../electron/ocr/catalog';
import { digupPipeline } from '../electron/ocr/digup_pipeline';

function extractBaselineItems(rawText: string, filePath: string) {
  const items: any[] = [];
  const lines = rawText.split('\n').map(l => l.trim()).filter(l => l.length > 2);

  for (const line of lines) {
    const segments = line.split(/[_\/|•—\-]+/).map(s => s.trim()).filter(s => s.length > 2);
    for (const segment of segments) {
      const cleaned = segment.replace(/^[^a-zA-Z]+/, '').trim();
      if (cleaned.length < 3) continue;

      let qty = 1;
      const qtyMatch = segment.match(/(?:x\s*(\d+)|\((\d+)\s*x?\)|\b(\d+)\s*x\b)/i);
      if (qtyMatch) {
        qty = parseInt(qtyMatch[1] || qtyMatch[2] || qtyMatch[3], 10);
      }

      const spaced = cleaned
        .replace(/(prime|systems|neuroptics|chassis|blueprint|blade|barrel|receiver|stock|handle|carapace|cerebrum|relic|lith|meso|neo|axi)/gi, ' $1 ')
        .replace(/\s+/g, ' ')
        .trim();

      const match = catalog.findFuzzy(spaced, 0.75) || catalog.findFuzzy(cleaned, 0.75);
      if (match) {
        const catItem = match.item;
        const itemId = `inv_${catItem.name.toLowerCase().replace(/[^a-z0-9]+/g, '_')}`;
        if (!items.some(i => i.id === itemId)) {
          items.push({
            id: itemId,
            name: catItem.name,
            quantity: qty
          });
        }
      }
    }
  }
  return items;
}

interface BenchmarkRunResult {
  file: string;
  baseline: {
    itemCount: number;
    items: { name: string; qty: number }[];
    falsePositives: string[];
    latencyMs: number;
  };
  digup: {
    layout: string;
    itemCount: number;
    items: { name: string; qty: number; marketSlug: string; score: number }[];
    falsePositives: string[];
    latencyMs: number;
  };
}

const targetScreenshots = [
  "C:\\Users\\fauzu\\OneDrive\\Pictures\\Screenshots\\Screenshot 2026-10-23 155134.png",
  "C:\\Users\\fauzu\\OneDrive\\Pictures\\Screenshots\\Screenshot 2026-10-23 155253.png",
  "C:\\Users\\fauzu\\OneDrive\\Pictures\\Screenshots\\Screenshot 2026-10-23 161318.png",
  "C:\\Users\\fauzu\\OneDrive\\Pictures\\Screenshots\\Screenshot 2026-10-23 161955.png"
];

// Ground truth expected items (from human visual inspection of the screenshots)
const groundTruthMap: Record<string, string[]> = {
  "Screenshot 2026-10-23 155134.png": [
    "Banshee Prime Chassis",
    "Banshee Prime Neuroptics",
    "Banshee Prime Systems",
    "Nova Prime",
    "Torid",
    "Tonkkatt"
  ],
  "Screenshot 2026-10-23 155253.png": [
    "Orthos Prime",
    "Reaper Prime",
    "Rubico Prime",
    "Pyrana Prime",
    "Hydroid Prime",
    "Nyx Prime"
  ],
  "Screenshot 2026-10-23 161318.png": [
    "Latron Prime Blueprint",
    "Limbo Prime Blueprint",
    "Nyx Prime Blueprint",
    "Orthos Prime Blueprint",
    "Pyrana Prime Blueprint",
    "Reaper Prime Blueprint",
    "Rhino Prime Blueprint",
    "Rubico Prime Blueprint",
    "Tiberon Prime Blueprint",
    "Valkyr Prime Blueprint",
    "Kavasa Prime Buckle"
  ],
  "Screenshot 2026-10-23 161955.png": [
    "Serro",
    "Silva & Aegis",
    "Spectra",
    "Sydon",
    "Tekko",
    "Tonbo",
    "Twin Basolk",
    "Twin Grakatas",
    "Twin Krohkur",
    "Venka",
    "Volnus",
    "Zakti",
    "Zylok",
    "Acrid",
    "Gammacor",
    "Hystrix",
    "Sonicor",
    "Skiajati",
    "Zenistar"
  ]
};

async function runBenchmark() {
  console.log('================================================================');
  console.log('   HEAD-TO-HEAD BENCHMARK: DIGUP PATTERN VS TESSERACT BASELINE   ');
  console.log('================================================================\n');

  const results: BenchmarkRunResult[] = [];

  for (const s of targetScreenshots) {
    if (!fs.existsSync(s)) {
      console.warn(`Screenshot missing: ${s}`);
      continue;
    }
    const fileName = path.basename(s);
    const expected = groundTruthMap[fileName] || [];
    console.log(`\n----------------------------------------------------------------`);
    console.log(`TESTING: ${fileName} (Ground Truth: ${expected.length} items)`);
    console.log(`----------------------------------------------------------------`);

    // --- 1. RUN BASELINE (Full image Tesseract + regex/fuzzy) ---
    const baseStart = performance.now();
    const tesseractRes = await Tesseract.recognize(s, 'eng');
    const baseItems = extractBaselineItems(tesseractRes.data.text || '', s);
    const baseLatency = performance.now() - baseStart;

    const baseFalsePositives: string[] = [];
    for (const item of baseItems) {
      const isExpected = expected.some(exp => item.name.toLowerCase().includes(exp.toLowerCase()) || exp.toLowerCase().includes(item.name.toLowerCase()));
      if (!isExpected) {
        baseFalsePositives.push(item.name);
      }
    }

    console.log(`\n[Baseline Tesseract] Items Found: ${baseItems.length} (Latency: ${baseLatency.toFixed(0)}ms)`);
    console.log(`  Items: ${baseItems.map(i => `${i.name} (x${i.quantity})`).join(', ')}`);
    if (baseFalsePositives.length > 0) {
      console.log(`  False Positives (${baseFalsePositives.length}): ${baseFalsePositives.join(', ')}`);
    }

    // --- 2. RUN DIGUP PIPELINE (Spatial Chunks + Hybrid Retrieval + Direct Slugs) ---
    const digupResult = await digupPipeline.processScreenshot(s);

    const digupFalsePositives: string[] = [];
    for (const item of digupResult.itemsDetected) {
      const isExpected = expected.some(exp => item.name.toLowerCase().includes(exp.toLowerCase()) || exp.toLowerCase().includes(item.name.toLowerCase()));
      if (!isExpected) {
        digupFalsePositives.push(item.name);
      }
    }

    console.log(`\n[DigUp Pattern] Layout: ${digupResult.layoutType}, Items Found: ${digupResult.itemsDetected.length} (Latency: ${digupResult.latencyMs.toFixed(0)}ms)`);
    console.log(`  Items: ${digupResult.itemsDetected.map(i => `${i.name} (x${i.quantity})`).join(', ')}`);
    console.log(`  Resolved Market Slugs:`);
    digupResult.cards.forEach(c => {
      console.log(`    - Chunk [${c.row},${c.col}] "${c.rawTitleText}" -> ${c.matchedItem.matchedName} (Market Slug: ${c.matchedItem.marketSlug}, Score: ${c.matchedItem.score.toFixed(2)})`);
    });
    if (digupFalsePositives.length > 0) {
      console.log(`  False Positives (${digupFalsePositives.length}): ${digupFalsePositives.join(', ')}`);
    }

    results.push({
      file: fileName,
      baseline: {
        itemCount: baseItems.length,
        items: baseItems.map(i => ({ name: i.name, qty: i.quantity })),
        falsePositives: baseFalsePositives,
        latencyMs: baseLatency
      },
      digup: {
        layout: digupResult.layoutType,
        itemCount: digupResult.itemsDetected.length,
        items: digupResult.cards.map(c => ({
          name: c.matchedItem.matchedName,
          qty: c.quantity,
          marketSlug: c.matchedItem.marketSlug,
          score: c.matchedItem.score
        })),
        falsePositives: digupFalsePositives,
        latencyMs: digupResult.latencyMs
      }
    });
  }

  await digupPipeline.terminate();

  console.log('\n================================================================');
  console.log('                     FINAL SUMMARY BENCHMARK                    ');
  console.log('================================================================');
  for (const r of results) {
    const expected = groundTruthMap[r.file] || [];
    console.log(`\nScreenshot: ${r.file}`);
    console.log(`  Ground Truth Items:     ${expected.length}`);
    console.log(`  Baseline Detected:      ${r.baseline.itemCount} (False Positives: ${r.baseline.falsePositives.length}) in ${r.baseline.latencyMs.toFixed(0)}ms`);
    console.log(`  DigUp Pattern Detected: ${r.digup.itemCount} (False Positives: ${r.digup.falsePositives.length}) in ${r.digup.latencyMs.toFixed(0)}ms`);
  }
}

runBenchmark().catch(console.error);
