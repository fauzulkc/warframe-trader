import Items from '@wfcd/items';

const items = new Items();
const relics = items.filter((i: any) => i.category === 'Relics' || (i.name && i.name.includes('Neo M1')));
console.log('Total relics in items:', relics.length);
if (relics.length > 0) {
  console.log('First 5 relics:', relics.slice(0, 5).map((r: any) => ({ name: r.name, category: r.category, imageName: r.imageName })));
} else {
  const anyRelic = items.filter((i: any) => i.name && i.name.includes('Relic'));
  console.log('Any items with Relic in name:', anyRelic.length);
  if (anyRelic.length > 0) {
    console.log('Sample relic items:', anyRelic.slice(0, 5).map((r: any) => ({ name: r.name, category: r.category, imageName: r.imageName })));
  }
}
