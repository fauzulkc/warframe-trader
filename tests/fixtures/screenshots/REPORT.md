# Screenshot accuracy report

Generated 2026-10-24T11:39:43.311Z · 25 screenshots · 725s total · offline OCR

| Metric | Result |
| --- | --- |
| Items found (recall) | 301/335 = **89.9%** |
| Detections that were right (precision) | 301/321 = **93.8%** |
| Stack counts exactly right | 259/301 = **86.0%** |
| Unowned relics wrongly detected | 0 |

| Screenshot | Screen | Detected layout | Found | Recall | Precision | Counts right | Time |
| --- | --- | --- | --- | --- | --- | --- | --- |
| foundry_banshee_crop.png | FOUNDRY | FOUNDRY | 6/6 | 100% | 86% | 6/6 | 21.7s |
| foundry_1.png | FOUNDRY | FOUNDRY | 6/6 | 100% | 86% | 6/6 | 18.2s |
| foundry_2.png | FOUNDRY | FOUNDRY | 6/6 | 100% | 100% | 6/6 | 25.1s |
| foundry_3.png | FOUNDRY | FOUNDRY | 6/6 | 100% | 100% | 5/6 | 30.9s |
| foundry_4.png | FOUNDRY | FOUNDRY | 6/6 | 100% | 100% | 4/6 | 22.0s |
| foundry_5.png | FOUNDRY | FOUNDRY | 5/6 | 83% | 100% | 4/5 | 27.5s |
| foundry_6.png | FOUNDRY | FOUNDRY | 6/6 | 100% | 100% | 6/6 | 28.4s |
| foundry_7_strip.png | FOUNDRY | FOUNDRY | 3/3 | 100% | 100% | 2/3 | 16.9s |
| relics_radiant.png | RELICS | RELICS | 17/20 | 85% | 89% | 13/17 | 47.7s |
| relics_mixed.png | RELICS | RELICS | 16/19 | 84% | 94% | 11/16 | 34.8s |
| relics_lith.png | RELICS | RELICS | 16/20 | 80% | 84% | 14/16 | 35.1s |
| relics_meso.png | RELICS | RELICS | 15/20 | 75% | 88% | 14/15 | 45.0s |
| relics_neo_unowned.png | RELICS | RELICS | 8/11 | 73% | 80% | 7/8 | 30.9s |
| inv_prime_parts_1.png | INVENTORY | INVENTORY | 16/18 | 89% | 94% | 15/16 | 33.1s |
| inv_prime_parts_2.png | INVENTORY | INVENTORY | 17/18 | 94% | 94% | 13/17 | 39.7s |
| inv_prime_parts_3.png | INVENTORY | INVENTORY | 11/18 | 61% | 85% | 8/11 | 41.2s |
| inv_prime_parts_4_crop.png | INVENTORY | UNKNOWN | 7/11 | 64% | 78% | 1/7 | 19.5s |
| inv_warframes_tooltip.png | INVENTORY | INVENTORY | 17/17 | 100% | 94% | 15/17 | 48.0s |
| inv_warframes_crop.png | INVENTORY | INVENTORY | 10/10 | 100% | 100% | 10/10 | 13.0s |
| inv_weapons_1.png | INVENTORY | INVENTORY | 17/17 | 100% | 94% | 12/17 | 29.8s |
| inv_weapons_2.png | INVENTORY | INVENTORY | 17/17 | 100% | 100% | 16/17 | 21.3s |
| inv_weapons_3.png | INVENTORY | INVENTORY | 18/18 | 100% | 100% | 18/18 | 17.0s |
| inv_weapons_4.png | INVENTORY | INVENTORY | 18/18 | 100% | 100% | 18/18 | 18.6s |
| inv_weapons_5.png | INVENTORY | INVENTORY | 18/18 | 100% | 100% | 17/18 | 22.1s |
| inv_weapons_6_tooltip.png | INVENTORY | INVENTORY | 19/20 | 95% | 100% | 18/19 | 37.4s |

## Differences

**foundry_banshee_crop.png**
- missed: —
- extra: lex prime
- wrong count: —

**foundry_1.png**
- missed: —
- extra: corinth
- wrong count: —

**foundry_3.png**
- missed: —
- extra: —
- wrong count: oberon prime neuroptics (got 1, want 2)

**foundry_4.png**
- missed: —
- extra: —
- wrong count: odonata prime systems (got NaN, want 1), limbo prime (got 9, want 5)

**foundry_5.png**
- missed: bo prime
- extra: —
- wrong count: latron prime (got 1, want 2)

**foundry_7_strip.png**
- missed: —
- extra: —
- wrong count: tiberon prime (got 7, want 2)

**relics_radiant.png**
- missed: axi a3, axi h3, axi l2
- extra: axi m3, axi a5
- wrong count: lith c2 (got 44, want 1), lith o1 (got 4, want 2), lith v5 (got 1, want 7), meso b2 (got 1, want 3)

**relics_mixed.png**
- missed: meso z1, axi a21, axi l2
- extra: axi a2
- wrong count: neo g1 (got 5, want 1), lith v5 (got 420, want 1), lith z2 (got 5, want 1), neo l1 (got 4, want 1), axi a3 (got 4, want 1)

**relics_lith.png**
- missed: lith b5, lith s19, lith z1, meso a12
- extra: lith g5, lith l3, meso a7
- wrong count: lith h2 (got 2, want 11), lith v11 (got 35, want 1)

**relics_meso.png**
- missed: meso b3, meso d2, meso r1, meso t3, neo c11
- extra: meso d7, neo o1
- wrong count: meso t1 (got 1, want 28)

**relics_neo_unowned.png**
- missed: neo n8, neo y2, requiem eterna
- extra: neo v1, neo v2
- wrong count: neo h2 (got 74, want 2)

**inv_prime_parts_1.png**
- missed: akstiletto prime link, carrier prime carapace
- extra: akstiletto prime
- wrong count: boltor prime receiver (got 1, want 2)

**inv_prime_parts_2.png**
- missed: mirage prime neuroptics
- extra: mirage prime
- wrong count: kronen prime handle (got 1, want 2), mirage prime systems (got 23, want 3), pyrana prime barrel (got 1, want 4), pyrana prime receiver (got 1, want 3)

**inv_prime_parts_3.png**
- missed: tiberon prime receiver, valkyr prime chassis, valkyr prime systems, wyrm prime carapace, zephyr prime neuroptics, bo prime, hydroid prime
- extra: tigris prime, zephyr prime
- wrong count: venka prime blades (got 1, want 5), banshee prime (got 943, want 4), kronen prime (got 2, want 1)

**inv_prime_parts_4_crop.png**
- missed: limbo prime, pyrana prime, rhino prime, valkyr prime
- extra: nyx, rubico
- wrong count: latron prime (got 1, want 2), nyx prime (got 2, want 1), reaper prime (got 3, want 1), rubico prime (got 4, want 1), tiberon prime (got 3, want 2), kavasa prime buckle (got 8, want 1)

**inv_warframes_tooltip.png**
- missed: —
- extra: trinity
- wrong count: loki prime (got 4, want 1), banshee (got 2, want 1)

**inv_weapons_1.png**
- missed: —
- extra: ignis
- wrong count: attica (got 2, want 1), baza (got 2, want 1), convectrix (got 2, want 1), corinth (got 2, want 1), daikyu (got 2, want 1)

**inv_weapons_2.png**
- missed: —
- extra: —
- wrong count: supra vandal (got 2, want 1)

**inv_weapons_5.png**
- missed: —
- extra: —
- wrong count: silva and aegis (got 2, want 1)

**inv_weapons_6_tooltip.png**
- missed: cradily
- extra: —
- wrong count: sonicor (got 3, want 1)
