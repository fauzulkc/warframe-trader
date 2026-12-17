import { test, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'fs';
import path from 'path';
import {
  buildPlan,
  farmRoute,
  runsFor,
  sourcesFor,
  splitPlaces,
  usedBy,
  type RecipeData
} from '../shared/planner';
import type { VaultHoldings } from '../shared/aleca';

// A miniature of electron/data/recipes.json: a frame whose parts are built
// from their own blueprints, a prime weapon made of relic parts, and a weapon
// that consumes another weapon.
const RHINO = '/Lotus/Powersuits/Rhino/Rhino';
const RHINO_BP = '/Lotus/Types/Recipes/WarframeRecipes/RhinoBlueprint';
const RHINO_CHASSIS = '/Lotus/Types/Recipes/WarframeRecipes/RhinoChassisComponent';
const RHINO_CHASSIS_BP = '/Lotus/Types/Recipes/WarframeRecipes/RhinoChassisBlueprint';
const RHINO_HELMET = '/Lotus/Types/Recipes/WarframeRecipes/RhinoHelmetComponent';
const RHINO_HELMET_BP = '/Lotus/Types/Recipes/WarframeRecipes/RhinoHelmetBlueprint';
const NEURODE = '/Lotus/Types/Items/MiscItems/Neurode';
const CELL = '/Lotus/Types/Items/MiscItems/OrokinCell';
const BRATON_P = '/Lotus/Weapons/Tenno/Rifle/BratonPrime';
const BRATON_P_BP = '/Lotus/Types/Recipes/Weapons/BratonPrimeBlueprint';
const BRATON_P_BARREL = '/Lotus/Types/Recipes/Weapons/WeaponParts/BratonPrimeBarrel';
const BRONCO_P = '/Lotus/Weapons/Tenno/Pistol/BroncoPrime';
const AKBRONCO_P = '/Lotus/Weapons/Tenno/Pistols/AkbroncoPrime';
const AKBRONCO_P_BP = '/Lotus/Types/Recipes/Weapons/AkbroncoPrimeBlueprint';

const DATA: RecipeData = {
  items: {
    [RHINO]: {
      name: 'Rhino',
      category: 'Warframe',
      credits: 25000,
      components: [
        { id: RHINO_BP, count: 1 },
        { id: RHINO_CHASSIS, count: 1 },
        { id: RHINO_HELMET, count: 1 },
        { id: NEURODE, count: 1 }
      ]
    },
    [BRATON_P]: {
      name: 'Braton Prime',
      category: 'Primary',
      isPrime: true,
      credits: 15000,
      components: [
        { id: BRATON_P_BP, count: 1 },
        { id: BRATON_P_BARREL, count: 1 },
        { id: CELL, count: 10 }
      ]
    },
    [BRONCO_P]: {
      name: 'Bronco Prime',
      category: 'Secondary',
      components: [{ id: '/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint', count: 1 }]
    },
    [AKBRONCO_P]: {
      name: 'Akbronco Prime',
      category: 'Secondary',
      components: [
        { id: AKBRONCO_P_BP, count: 1 },
        { id: BRONCO_P, count: 2 }
      ]
    }
  },
  parts: {
    [RHINO_BP]: { name: 'Rhino Blueprint', kind: 'blueprint', location: 'Market — 35,000 credits' },
    [RHINO_CHASSIS]: {
      name: 'Rhino Chassis',
      kind: 'part',
      blueprint: RHINO_CHASSIS_BP,
      drops: [{ where: 'Venus/Fossa (Assassination)', kind: 'node', chance: 38.72, rarity: 'Common' }]
    },
    [RHINO_HELMET]: {
      name: 'Rhino Neuroptics',
      kind: 'part',
      blueprint: RHINO_HELMET_BP,
      drops: [{ where: 'Venus/Fossa (Assassination)', kind: 'node', chance: 38.72, rarity: 'Common' }]
    },
    [NEURODE]: { name: 'Neurodes', kind: 'resource', location: 'Earth, Lua, Eris Mortem, and Deimos' },
    [CELL]: { name: 'Orokin Cell', kind: 'resource', location: 'Ceres and Saturn' },
    [BRATON_P_BP]: {
      name: 'Braton Prime Blueprint',
      kind: 'blueprint',
      drops: [
        { where: 'Lith B11', kind: 'relic', chance: 11, radiant: 20, rarity: 'Uncommon' },
        { where: 'Axi G11', kind: 'relic', chance: 11, radiant: 20, rarity: 'Uncommon' }
      ]
    },
    [BRATON_P_BARREL]: {
      name: 'Braton Prime Barrel',
      kind: 'part',
      drops: [{ where: 'Axi A17', kind: 'relic', chance: 2, radiant: 10, rarity: 'Rare' }]
    },
    [AKBRONCO_P_BP]: { name: 'Akbronco Prime Blueprint', kind: 'blueprint' },
    '/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint': { name: 'Bronco Prime Blueprint', kind: 'blueprint' },
    [BRONCO_P]: { name: 'Bronco Prime', kind: 'item' }
  },
  blueprints: {
    [RHINO_BP]: RHINO,
    [RHINO_CHASSIS_BP]: RHINO_CHASSIS,
    [RHINO_HELMET_BP]: RHINO_HELMET,
    [BRATON_P_BP]: BRATON_P,
    [AKBRONCO_P_BP]: AKBRONCO_P,
    '/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint': BRONCO_P
  },
  vaultedRelics: ['Axi G11']
};

const holdings = (h: Partial<VaultHoldings>): VaultHoldings => ({
  blueprints: {},
  items: {},
  gear: {},
  xp: {},
  foundry: [],
  ...h
});

const NOW = new Date('2026-12-17T12:00:00Z');
const plan = (h: Partial<VaultHoldings>, credits = 1_000_000) => buildPlan(DATA, holdings(h), { credits, now: NOW });
const item = (p: ReturnType<typeof plan>, id: string) => p.items.find(i => i.id === id)!;

describe('Staging an item against the vault', () => {
  test('nothing held is "missing"', () => {
    assert.equal(item(plan({}), RHINO).stage, 'missing');
  });

  test('a maxed item is mastered even after it was sold', () => {
    const p = plan({ xp: { [RHINO]: 900_000 } });
    assert.equal(item(p, RHINO).stage, 'mastered');
    assert.equal(item(p, RHINO).rank, 30);
  });

  test('an owned item below max is "level", with its rank from affinity', () => {
    const it = item(plan({ gear: { [BRATON_P]: 1 }, xp: { [BRATON_P]: 200_000 } }), BRATON_P);
    assert.equal(it.stage, 'level');
    // Weapon curve: rank^2 * 500 -> 200k is rank 20.
    assert.equal(it.rank, 20);
  });

  test('sold before max is flagged so the planner can suggest a rebuild', () => {
    const it = item(plan({ xp: { [BRATON_P]: 100_000 } }), BRATON_P);
    assert.equal(it.soldUnmastered, true);
    assert.equal(it.stage, 'missing');
  });

  test('every piece in hand is "buildable"', () => {
    const it = item(
      plan({ blueprints: { [BRATON_P_BP]: 1 }, items: { [BRATON_P_BARREL]: 1, [CELL]: 10 } }),
      BRATON_P
    );
    assert.equal(it.stage, 'buildable');
    assert.equal(it.missingCount, 0);
    assert.equal(it.progress, 1);
  });

  test('buildable but short on credits says so without changing stage', () => {
    const it = item(
      buildPlan(DATA, holdings({ blueprints: { [BRATON_P_BP]: 1 }, items: { [BRATON_P_BARREL]: 1, [CELL]: 10 } }), { credits: 100, now: NOW }),
      BRATON_P
    );
    assert.equal(it.stage, 'buildable');
    assert.equal(it.creditsShort, true);
  });

  test('a frame part whose blueprint is held is "craft", and the item is "craft-parts"', () => {
    const it = item(
      plan({ blueprints: { [RHINO_BP]: 1, [RHINO_CHASSIS_BP]: 1 }, items: { [RHINO_HELMET]: 1, [NEURODE]: 5 } }),
      RHINO
    );
    assert.equal(it.parts.find(p => p.id === RHINO_CHASSIS)!.state, 'craft');
    assert.equal(it.stage, 'craft-parts');
  });

  test('a part blueprint in the foundry is "building"', () => {
    const it = item(
      plan({
        blueprints: { [RHINO_BP]: 1 },
        items: { [RHINO_HELMET]: 1, [NEURODE]: 1 },
        foundry: [{ blueprint: RHINO_CHASSIS_BP, readyAt: '2026-12-18T00:00:00Z' }]
      }),
      RHINO
    );
    assert.equal(it.parts.find(p => p.id === RHINO_CHASSIS)!.state, 'building');
    assert.equal(it.stage, 'craft-parts');
  });

  test('too few of a resource is "short", not "have"', () => {
    const it = item(plan({ items: { [CELL]: 4 } }), BRATON_P);
    const cell = it.parts.find(p => p.id === CELL)!;
    assert.equal(cell.state, 'short');
    assert.equal(cell.have, 4);
  });

  test('resources alone are not a start; a blueprint is', () => {
    assert.equal(item(plan({ items: { [CELL]: 4 } }), BRATON_P).stage, 'missing');
    assert.equal(item(plan({ blueprints: { [BRATON_P_BP]: 1 } }), BRATON_P).stage, 'partial');
  });

  test('a weapon a recipe eats counts as building while it is in the foundry', () => {
    const it = item(
      plan({
        blueprints: { [AKBRONCO_P_BP]: 1 },
        foundry: [{ blueprint: '/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint', readyAt: '2026-12-18T00:00:00Z' }]
      }),
      AKBRONCO_P
    );
    // One Bronco Prime building is not two.
    assert.equal(it.parts.find(p => p.id === BRONCO_P)!.state, 'short');
    const withOne = item(
      plan({
        blueprints: { [AKBRONCO_P_BP]: 1 },
        gear: { [BRONCO_P]: 1 },
        foundry: [{ blueprint: '/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint', readyAt: '2026-12-18T00:00:00Z' }]
      }),
      AKBRONCO_P
    );
    assert.equal(withOne.parts.find(p => p.id === BRONCO_P)!.state, 'building');
  });

  test('owned gear with no recipe still shows up to level', () => {
    const p = buildPlan(DATA, holdings({}), {
      now: NOW,
      gear: [{ uniqueName: '/Lotus/Weapons/Kuva/KuvaBramma', name: 'Kuva Bramma', category: 'Primary', xp: 100_000, xpToMaster: 800_000 }]
    });
    const k = p.items.find(i => i.name === 'Kuva Bramma')!;
    assert.equal(k.stage, 'level');
    assert.equal(k.maxRank, 40);
  });

  test('a recipe that eats two weapons needs two copies', () => {
    const one = item(plan({ blueprints: { [AKBRONCO_P_BP]: 1 }, gear: { [BRONCO_P]: 1 } }), AKBRONCO_P);
    assert.equal(one.parts.find(p => p.id === BRONCO_P)!.state, 'short');
    const two = item(plan({ blueprints: { [AKBRONCO_P_BP]: 1 }, gear: { [BRONCO_P]: 2 } }), AKBRONCO_P);
    assert.equal(two.stage, 'buildable');
  });
});

describe('The foundry queue', () => {
  test('names each row, ties it to its item, and knows what is ready', () => {
    const p = plan({
      foundry: [
        { blueprint: BRATON_P_BP, readyAt: '2026-12-17T11:00:00Z' },
        { blueprint: RHINO_HELMET_BP, readyAt: '2026-12-18T11:00:00Z' },
        { blueprint: '/Lotus/Types/Recipes/Components/FormaBlueprint', readyAt: '2026-12-19T11:00:00Z' }
      ]
    });
    assert.deepEqual(
      p.foundry.map(f => [f.name, f.ready]),
      [
        ['Braton Prime', true],
        ['Rhino Neuroptics', false],
        ['Forma', false]
      ]
    );
    assert.equal(item(p, BRATON_P).stage, 'claim');
  });

  test('an item still building is "building" with its ready time', () => {
    const it = item(plan({ foundry: [{ blueprint: BRATON_P_BP, readyAt: '2026-12-18T00:00:00Z' }] }), BRATON_P);
    assert.equal(it.stage, 'building');
    assert.equal(it.readyAt, '2026-12-18T00:00:00Z');
  });

  test('an owned item is "level", even with a second copy in the foundry', () => {
    const it = item(
      plan({ gear: { [BRATON_P]: 1 }, foundry: [{ blueprint: BRATON_P_BP, readyAt: '2026-12-17T00:00:00Z' }] }),
      BRATON_P
    );
    assert.equal(it.stage, 'level');
  });
});

describe('Where to farm', () => {
  test('runsFor gives the runs for a 90% chance', () => {
    assert.equal(runsFor(100), 1);
    assert.equal(runsFor(50), 4); // 1 - 0.5^4 = 93.75%
    assert.equal(runsFor(11), 20);
    assert.equal(runsFor(0), Infinity);
  });

  test('relics held come first, vaulted ones last, with counts and averages', () => {
    const rows = sourcesFor(BRATON_P_BP, DATA, [
      { name: 'Lith B11', tier: 'Lith', uniqueName: '', intact: 3, exceptional: 0, flawless: 0, radiant: 0, total: 3, vaulted: false }
    ]);
    assert.deepEqual(rows.map(r => r.where), ['Lith B11', 'Axi G11']);
    assert.equal(rows[0].relicsOwned, 3);
    assert.equal(rows[0].avgRuns, 9.1);
    assert.equal(rows[1].vaulted, true);
  });

  test('a resource shows the known best node and the game\'s planet list', () => {
    const rows = sourcesFor(CELL, DATA);
    assert.equal(rows[0].kind, 'tip');
    assert.match(rows[0].where, /Helene/);
    assert.equal(rows[1].where, 'Ceres and Saturn');
  });

  test('splitPlaces reads the game\'s location lines', () => {
    assert.deepEqual(splitPlaces('Venus, Ceres, and the Kuva Fortress'), ['Venus', 'Ceres', 'Kuva Fortress']);
    assert.deepEqual(splitPlaces('Mars and Uranus'), ['Mars', 'Uranus']);
  });
});

describe('Reverse lookup and the farm list', () => {
  test('usedBy lists every recipe that wants a resource', () => {
    const p = plan({});
    assert.deepEqual(usedBy(CELL, p).map(u => [u.name, u.need]), [['Braton Prime', 10]]);
    assert.deepEqual(usedBy(NEURODE, p).map(u => u.name), ['Rhino']);
  });

  test('shortfalls are netted once across targets and grouped by place', () => {
    const h = holdings({ items: { [NEURODE]: 0, [CELL]: 4 }, blueprints: { [RHINO_CHASSIS_BP]: 1 } });
    const p = buildPlan(DATA, h, { credits: 1e6, now: NOW });
    const route = farmRoute([item(p, RHINO), item(p, BRATON_P)], DATA, h);

    const cell = route.shortfalls.find(s => s.partId === CELL)!;
    assert.equal(cell.short, 6);
    assert.equal(cell.runs, 1); // ~10 per run at Helene

    // The chassis blueprint is held, so it is a foundry job, not a farm.
    assert.ok(!route.shortfalls.some(s => s.partId === RHINO_CHASSIS));
    // Neuroptics are missing and drop on Fossa.
    const fossa = route.stops.find(s => s.place === 'Venus — Fossa (Assassination)')!;
    assert.deepEqual(fossa.needs.map(n => n.name), ['Rhino Neuroptics']);
    // The known best node for Orokin Cells outranks the bare planet list.
    const best = route.stops.findIndex(s => s.kind === 'best' && /Helene/.test(s.place));
    const saturn = route.stops.findIndex(s => s.place === 'Saturn');
    assert.ok(best >= 0 && best < saturn);
    // Planets from the location line become stops.
    assert.ok(route.stops.some(s => s.place === 'Saturn' && s.kind === 'planet'));
    assert.ok(route.stops.some(s => s.place === 'Market' && s.needs[0].partId === RHINO_BP));
  });

  test('a weapon another recipe eats is a foundry job, netted against copies building', () => {
    const h = holdings({
      blueprints: { [AKBRONCO_P_BP]: 1 },
      foundry: [{ blueprint: '/Lotus/Types/Recipes/Weapons/BroncoPrimeBlueprint', readyAt: '2026-12-18T00:00:00Z' }]
    });
    const p = buildPlan(DATA, h, { now: NOW });
    const route = farmRoute([item(p, AKBRONCO_P)], DATA, h);
    const bronco = route.shortfalls.find(s => s.partId === BRONCO_P)!;
    assert.equal(bronco.have, 1);
    assert.equal(bronco.short, 1);
    assert.deepEqual(route.stops.map(s => s.kind), ['foundry']);
    assert.equal(route.unknown.length, 0);
  });
});

describe('The generated recipe data', () => {
  const file = path.join(process.cwd(), 'electron', 'data', 'recipes.json');
  const real: RecipeData | null = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, 'utf-8')) : null;

  test('has Rhino with its three parts, blueprint and Neurodes', { skip: !real }, () => {
    const rhino = real!.items[RHINO];
    assert.equal(rhino.name, 'Rhino');
    const names = rhino.components.map(c => real!.parts[c.id].name).sort();
    assert.deepEqual(names, ['Neurodes', 'Rhino Blueprint', 'Rhino Chassis', 'Rhino Neuroptics', 'Rhino Systems']);
    assert.equal(real!.parts[RHINO_CHASSIS].blueprint, RHINO_CHASSIS_BP);
    assert.equal(real!.blueprints[RHINO_CHASSIS_BP], RHINO_CHASSIS);
  });

  test('folds Akbronco Prime\'s two Bronco Primes into one line of two', { skip: !real }, () => {
    const ak = Object.values(real!.items).find(i => i.name === 'Akbronco Prime')!;
    const bronco = ak.components.find(c => real!.parts[c.id].name === 'Bronco Prime')!;
    assert.equal(bronco.count, 2);
    assert.equal(real!.parts[bronco.id].kind, 'item');
  });

  test('folds relic drops into one row per relic with Intact and Radiant chances', { skip: !real }, () => {
    const bp = real!.parts[BRATON_P_BP];
    const relics = (bp.drops ?? []).filter(d => d.kind === 'relic');
    assert.ok(relics.length > 0);
    assert.equal(new Set(relics.map(r => r.where)).size, relics.length);
    assert.ok(relics.every(r => !/Relic|\(/.test(r.where)));
  });

  test('gives most resources a source', { skip: !real }, () => {
    const res = Object.values(real!.parts).filter(p => p.kind === 'resource');
    const sourced = res.filter(p => p.location || p.drops?.length);
    assert.ok(sourced.length / res.length > 0.9, `${sourced.length}/${res.length} resources have a source`);
  });
});
