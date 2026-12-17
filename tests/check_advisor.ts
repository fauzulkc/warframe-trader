import { initDatabase, getAllInventory } from '../electron/db/database';
import { tradeAdvisor } from '../electron/market/trade_advisor';
import { catalog } from '../electron/ocr/catalog';

async function main() {
  await initDatabase();
  const inv = getAllInventory();
  console.log(`Inventory count: ${inv.length}`);

  const sets = tradeAdvisor.getCompleteSetsToSell(inv);
  console.log(`\nComplete Sets (${sets.length}):`);
  sets.forEach(s => console.log(`- ${s.name}: ${s.completeSetMarketPrice}p, ready to sell: ${s.canSellAsSet}`));

  const loose = tradeAdvisor.getLooseHighValuePartsToSell(inv);
  console.log(`\nLoose Sales (${loose.length}):`);
  loose.forEach(l => console.log(`- ${l.name} (qty ${l.surplusQuantity}): ~${l.estimatedPlatPerUnit}p each`));

  const baro = tradeAdvisor.getBaroKioskChecklist(inv);
  console.log(`\nBaro Melt Candidates (${baro.items.length}):`);
  console.log(`Total Ducats: ${baro.totalGuaranteedDucats}`);
  baro.items.slice(0, 5).forEach(b => console.log(`- ${b.name} (qty ${b.recommendedMeltQuantity}): ${b.ducatsPerUnit}d, ratio ${b.ducatPlatRatio}`));

  const weapons = tradeAdvisor.getSpecialTradeableWeapons(inv);
  console.log(`\nSpecial Weapons (${weapons.length}):`);
  weapons.forEach(w => console.log(`- ${w.name}: Rank [${w.rank}], tradeable: ${w.isTradeable}, warning: ${w.warning}`));

  const relics = catalog.findRelicSynergies(inv);
  console.log(`\nRelic Synergies (${relics.length}):`);
  relics.slice(0, 4).forEach(r => console.log(`- ${r.relicName} (${r.countHeld} owned) -> missing ${r.missingPartName} for ${r.primeSetName}`));
}

main().catch(console.error);
