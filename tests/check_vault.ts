import { initDatabase, getAllInventory } from '../electron/db/database';

async function main() {
  console.log('Initializing database...');
  await initDatabase();
  const inv = getAllInventory();
  console.log(`Success! Total items in inventory: ${inv.length}`);
  console.log('Sample items:');
  inv.slice(0, 5).forEach(it => {
    console.log(`- ${it.name} (x${it.quantity}) [${it.category}] - ${it.ducatValue}d, ${it.platPrice}p`);
  });
}

main().catch(console.error);
