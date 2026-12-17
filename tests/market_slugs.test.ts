import { test, describe } from 'node:test';
import assert from 'node:assert';
import { resolveMarketSlug, unlistedMarketItems } from '../electron/market/market_slugs';
import rawCatalog from '../electron/data/catalog.json';

const RESOURCE_COMPONENTS = new Set(['Orokin Cell', 'Argon Crystal', 'Tellurium', 'Nitain Extract', 'Morphics', 'Control Module', 'Gallium', 'Forma']);

describe('warframe.market slug resolution', () => {
  test('Warframe part blueprints keep _blueprint, from names or our slugs', () => {
    assert.strictEqual(resolveMarketSlug('Hydroid Prime Systems Blueprint'), 'hydroid_prime_systems_blueprint');
    assert.strictEqual(resolveMarketSlug('Hydroid Prime Systems'), 'hydroid_prime_systems_blueprint');
    assert.strictEqual(resolveMarketSlug('nyx_prime_neuroptics_blueprint'), 'nyx_prime_neuroptics_blueprint');
    assert.strictEqual(resolveMarketSlug('inv_frost_prime_chassis'), 'frost_prime_chassis_blueprint');
  });

  test('Weapon parts drop the Blueprint suffix the app adds', () => {
    assert.strictEqual(resolveMarketSlug('Bronco Prime Barrel Blueprint'), 'bronco_prime_barrel');
    assert.strictEqual(resolveMarketSlug('Bronco Prime Barrel'), 'bronco_prime_barrel');
  });

  test('Main blueprints, sets and bare Prime names', () => {
    assert.strictEqual(resolveMarketSlug('Hydroid Prime Blueprint'), 'hydroid_prime_blueprint');
    assert.strictEqual(resolveMarketSlug('Hydroid Prime Blueprint Blueprint'), 'hydroid_prime_blueprint');
    assert.strictEqual(resolveMarketSlug('Hydroid Prime Set'), 'hydroid_prime_set');
    assert.strictEqual(resolveMarketSlug('hydroid_prime'), 'hydroid_prime_set');
  });

  test('Akimbo sets list the single weapon as a part', () => {
    assert.strictEqual(resolveMarketSlug('Akbronco Prime Bronco Prime'), 'bronco_prime_set');
    assert.strictEqual(resolveMarketSlug('Akbronco Prime Link'), 'akbronco_prime_link');
  });

  test('Relics: canonical name, refinements, bare codes, Vanguard era', () => {
    assert.strictEqual(resolveMarketSlug('Axi A1 Relic'), 'axi_a1_relic');
    assert.strictEqual(resolveMarketSlug('Axi A1 Radiant'), 'axi_a1_relic');
    assert.strictEqual(resolveMarketSlug('Neo N6'), 'neo_n6_relic');
    assert.strictEqual(resolveMarketSlug('Vanguard C1 Flawless'), 'vanguard_c1_relic');
  });

  test('Mods with ranks, arcanes and plain items', () => {
    assert.strictEqual(resolveMarketSlug('Serration'), 'serration');
    assert.strictEqual(resolveMarketSlug('Serration [10]'), 'serration');
    assert.strictEqual(resolveMarketSlug('Serration (R10)'), 'serration');
    assert.strictEqual(resolveMarketSlug('Serration Rank 10'), 'serration');
    assert.strictEqual(resolveMarketSlug('Arcane Energize'), 'arcane_energize');
    assert.strictEqual(resolveMarketSlug('Secura Dual Cestra'), 'secura_dual_cestra');
    assert.strictEqual(resolveMarketSlug('Ayatan Valana Sculpture'), 'ayatan_valana_sculpture');
  });

  test('Blueprint-only items trade as their blueprint', () => {
    assert.strictEqual(resolveMarketSlug('Lua Lens'), 'lua_lens_blueprint');
  });

  test('Unknown and unlisted names resolve to null', () => {
    assert.strictEqual(resolveMarketSlug(''), null);
    assert.strictEqual(resolveMarketSlug('Definitely Not An Item'), null);
    assert.strictEqual(resolveMarketSlug('Orokin Ducats'), null);
    // A plain blueprint never falls back to the built item
    assert.strictEqual(resolveMarketSlug('Basmu Blueprint'), 'basmu_blueprint');
    assert.strictEqual(resolveMarketSlug('Basmu'), null);
  });

  test('At least 99% of marketable catalog names resolve', () => {
    const names = new Set<string>();
    for (const item of rawCatalog as any[]) {
      const relic = (item.category === 'Relics' || item.type === 'Relic') && item.name.match(/^(Lith|Meso|Neo|Axi|Requiem)\s+([A-Za-z0-9]+)/i);
      if (relic) { if (item.tradable) names.add(`${relic[1]} ${relic[2]} Relic`); continue; }
      if (item.name.includes('Prime') && Array.isArray(item.components) && item.components.length) {
        names.add(`${item.name} Set`);
        for (const comp of item.components) {
          if (!comp.name || RESOURCE_COMPONENTS.has(comp.name)) continue;
          const full = comp.name.includes(item.name) ? comp.name : `${item.name} ${comp.name}`;
          names.add(full);
          names.add(`${full} Blueprint`);
        }
      }
      if (item.tradable) names.add(item.name);
    }
    const unlisted = new Set(unlistedMarketItems);
    const missing = [...names].filter(n => !resolveMarketSlug(n) && !unlisted.has(n));
    assert.deepStrictEqual(missing, [], 'names neither resolved nor recorded as unlisted');
    const resolved = [...names].filter(n => resolveMarketSlug(n)).length;
    const marketable = names.size - unlisted.size;
    assert.ok(resolved / marketable >= 0.99, `${resolved}/${marketable} resolved`);
  });
});
