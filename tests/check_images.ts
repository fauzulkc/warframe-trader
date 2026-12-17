import Items from '@wfcd/items';

const items = new Items();
console.log('Total items in @wfcd/items:', items.length);

const sample = items.find((i: any) => i.name === 'Hydroid Prime' || i.name === 'Hydroid Prime Chassis');
console.log('Sample item:', JSON.stringify(sample, null, 2));

const sampleRelic = items.find((i: any) => i.name && i.name.includes('Neo M1 Relic'));
console.log('Sample relic:', JSON.stringify(sampleRelic, null, 2));
