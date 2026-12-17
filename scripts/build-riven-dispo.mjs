// Generates electron/data/riven_dispo.json: current riven disposition and riven family per weapon.
// DE's Public Export (and @wfcd/items, built from it) now carries placeholder omegaAttenuation
// values, so the source is the community wiki's weapon data modules (Module:Weapons/data/*).
// Run with `npm run riven-dispo` after a disposition update; the app itself never fetches this.
import fs from 'fs';
import path from 'path';
import { fileURLToPath } from 'url';

const MODULES = ['primary', 'secondary', 'melee', 'archwing', 'modular', 'companion'];
const BASE = 'https://wiki.warframe.com/w/Module:Weapons/data/';
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'electron', 'data', 'riven_dispo.json');

const field = (block, name) => block.match(new RegExp(`\\n\\t\\t${name} = ([^\\n]+?),?\\n`))?.[1];
const str = v => v?.replace(/^"|"$/g, '');

const out = {};
for (const mod of MODULES) {
  const res = await fetch(`${BASE}${mod}?action=raw`, { headers: { 'User-Agent': 'warframe-trader-catalog/1.0' } });
  if (!res.ok) throw new Error(`${mod}: HTTP ${res.status}`);
  const lua = await res.text();
  // Top-level entries start with a tab-indented key: ["AX-52"] = { or Nataruk = {
  const blocks = lua.split(/\n\t(?:\["[^"]+"\]|[A-Za-z_]\w*) = \{/).slice(1);
  let count = 0;
  for (const block of blocks) {
    const name = str(field(block, 'Name'));
    const dispo = parseFloat(field(block, 'Disposition') ?? '');
    if (!name || !Number.isFinite(dispo)) continue;
    const retired = parseFloat(field(block, '_RetiredDisposition') ?? '');
    out[name] = {
      d: dispo,
      f: str(field(block, 'Family')) || undefined,
      ...(Number.isFinite(retired) && retired !== dispo ? { r: retired } : {})
    };
    count++;
  }
  console.log(`[riven-dispo] ${mod}: ${count} weapons`);
}

const sorted = Object.fromEntries(Object.entries(out).sort(([a], [b]) => a.localeCompare(b)));
fs.writeFileSync(OUT, JSON.stringify(sorted));
console.log(`[riven-dispo] Wrote ${Object.keys(sorted).length} weapons to ${OUT}`);
