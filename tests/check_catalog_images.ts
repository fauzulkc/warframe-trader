import Items from '@wfcd/items';

const items = new Items();

const queryNames = [
  'Hydroid Prime',
  'Valkyr Prime',
  'Pyrana Prime',
  'Rubico Prime',
  'Banshee Prime',
  'Supra Vandal',
  'Torid',
  'Vital Sense',
  'Galvanized Chamber',
  'Wyrm Prime',
  'Venka Prime',
  'Neo M1 Relic',
  'Meso Z1 Relic'
];

console.log('--- Checking Items in @wfcd/items ---');
for (const q of queryNames) {
  const found: any = items.find((i: any) => i.name && i.name.toLowerCase() === q.toLowerCase());
  if (found) {
    console.log(`[FOUND] ${found.name}: imageName = "${found.imageName}", category = "${found.category}"`);
    if (found.components && found.components.length > 0) {
      console.log(`  Components:`, found.components.map((c: any) => `${c.name} (img: ${c.imageName})`).join(', '));
    }
  } else {
    // Try partial search
    const partial: any = items.find((i: any) => i.name && i.name.toLowerCase().includes(q.toLowerCase()));
    if (partial) {
      console.log(`[PARTIAL] ${partial.name}: imageName = "${partial.imageName}"`);
    } else {
      console.log(`[NOT FOUND] ${q}`);
    }
  }
}
