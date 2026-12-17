// Generates electron/data/amp-parts.json: every operator amp part, keyed by the
// path the account snapshot stores, with the digit players actually call it by.
//
// An amp has no name of its own. The snapshot records three ModularParts and
// nothing else, so "which amp is this" is a lookup, and players write the answer
// as three digits — prism, scaffold, brace. 177 is a Raplak Prism, a Phahd
// Scaffold and an Anspatha Brace.
//
// The digits are not in the data; they are the order each vendor unlocks parts.
// Three vendor sets, in the order the game gates them:
//
//   Sent Set1   (the Quills, Cetus)        PartA/B/C -> 1 2 3
//   Corpus Set1 (Vox Solaris, Fortuna)     PartA/B/C -> 4 5 6
//   Sent Set2   (the Holdfasts, Zariman)   PartA     -> 7
//
// Checked against the names everyone knows: Granmu Prism is the 3, Certus Brace
// the 6, and 177 comes out as Raplak + Phahd + Anspatha, which is the amp the
// Eidolon guides name. The Mote amp is the tutorial one and gets digit 0.
//
// Run with `npm run amps` after bumping @wfcd/items.
import { createRequire } from 'module';
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const require = createRequire(import.meta.url);
const Items = require('@wfcd/items');

/** Barrel/Chassis/Grip is what the files call prism/scaffold/brace. */
const SLOT_OF = { Barrel: 'prism', Chassis: 'scaffold', Grip: 'brace' };
/** First digit of each vendor set, in unlock order, and who sells it. */
const SET_BASE = { 'Sent:1': 1, 'Corpus:1': 4, 'Sent:2': 7 };
const SET_VENDOR = {
  'Sent:1': { vendor: 'the Quills, Cetus', syndicate: 'QuillsSyndicate' },
  'Corpus:1': { vendor: 'Vox Solaris, Fortuna', syndicate: 'VoxSolarisSyndicate' },
  'Sent:2': { vendor: 'the Holdfasts, Zariman', syndicate: 'ZarimanSyndicate' }
};
const PART_OFFSET = { A: 0, B: 1, C: 2 };

const out = [];
for (const item of new Items()) {
  const u = item?.uniqueName ?? '';
  if (item?.type !== 'Amp' || !/OperatorAmplifiers/.test(u)) continue;

  // The tutorial amp has no set or part letter; it is the 0 of the notation.
  if (/Training|Mote/i.test(u) || /^Mote /.test(item.name ?? '')) {
    const slot = /Barrel/i.test(u) ? 'prism' : /Chassis/i.test(u) ? 'scaffold' : /Grip/i.test(u) ? 'brace' : null;
    if (slot) out.push({ uniqueName: u, name: item.name, slot, digit: 0 });
    continue;
  }

  const m = /Set(\d)\/(Barrel|Chassis|Grip)\/.*Part([ABC])$/.exec(u);
  if (!m) continue;
  const vendor = /\/Corpus\//.test(u) ? 'Corpus' : 'Sent';
  const key = `${vendor}:${m[1]}`;
  const base = SET_BASE[key];
  if (base === undefined) continue;

  out.push({
    uniqueName: u,
    name: item.name,
    slot: SLOT_OF[m[2]],
    digit: base + PART_OFFSET[m[3]],
    ...SET_VENDOR[key]
  });
}

out.sort((a, b) => a.digit - b.digit || a.slot.localeCompare(b.slot));

// Fail loudly rather than shipping a thin file. See build-arcanes.mjs — same
// reasoning, and this one is the more brittle of the two: it keys on the
// `OperatorAmplifiers` path and on a `Set<n>/<Slot>/...Part<A-C>` shape, so a
// rename on either leaves nothing and writes `[]`. Without a digit table the
// advisor cannot name an amp at all; the vault stores three part paths and no
// name, so an empty file silently turns every amp into "unknown".
//
// 24 parts today; the floor allows a part to be added or retired without
// nagging, but not the catalogue falling away.
const FLOOR = 20;
if (out.length < FLOOR) {
  throw new Error(
    `[amps] Only ${out.length} amp parts built, expected at least ${FLOOR}. ` +
      `@wfcd/items has probably moved the OperatorAmplifiers path or changed the ` +
      `Set/Slot/Part naming; electron/data/amp-parts.json left unchanged.`
  );
}

const here = path.dirname(fileURLToPath(import.meta.url));
const target = path.join(here, '..', 'electron', 'data', 'amp-parts.json');
fs.mkdirSync(path.dirname(target), { recursive: true });
fs.writeFileSync(target, JSON.stringify(out, null, 1));
console.log(`[amps] Wrote ${out.length} amp parts to ${target}`);
