# Raw OCR comparison

25 labelled screenshots from tests/fixtures/screenshots. "Readable" = every word of the item's name appears in the engine's raw text (no catalog matching, no preprocessing, no layout logic). Times are per image on this machine, after engine init (Windows OCR init 8 ms).

| Engine | Items readable | Name words found | Avg ms/image |
| --- | --- | --- | --- |
| Windows OCR 1x | 102/335 = **30.4%** | 368/655 = 56.2% | 83 |
| Windows OCR 2x | 191/335 = **57.0%** | 491/655 = 75.0% | 154 |
| Windows OCR 3x | 195/335 = **58.2%** | 494/655 = 75.4% | 247 |
| tesseract.js (raw, PSM 3) | 54/335 = **16.1%** | 225/655 = 34.4% | 1765 |

| Screenshot | Items | tesseract.js | Win 1x | Win 2x | Win 3x |
| --- | --- | --- | --- | --- | --- |
| foundry_banshee_crop.png | 6 | 5/6 · 1624 ms | 4/6 · 97 ms | 5/6 · 155 ms | 6/6 · 200 ms |
| foundry_1.png | 6 | 0/6 · 379 ms | 5/6 · 91 ms | 6/6 · 235 ms | 6/6 · 464 ms |
| foundry_2.png | 6 | 4/6 · 2491 ms | 5/6 · 114 ms | 6/6 · 223 ms | 6/6 · 486 ms |
| foundry_3.png | 6 | 5/6 · 1912 ms | 6/6 · 95 ms | 6/6 · 208 ms | 6/6 · 319 ms |
| foundry_4.png | 6 | 3/6 · 1934 ms | 6/6 · 100 ms | 6/6 · 186 ms | 5/6 · 335 ms |
| foundry_5.png | 6 | 3/6 · 1190 ms | 5/6 · 104 ms | 5/6 · 208 ms | 6/6 · 287 ms |
| foundry_6.png | 6 | 2/6 · 1246 ms | 4/6 · 83 ms | 5/6 · 251 ms | 6/6 · 289 ms |
| foundry_7_strip.png | 3 | 3/3 · 567 ms | 3/3 · 45 ms | 3/3 · 92 ms | 3/3 · 143 ms |
| relics_radiant.png | 20 | 0/20 · 3313 ms | 0/20 · 87 ms | 5/20 · 155 ms | 5/20 · 235 ms |
| relics_mixed.png | 19 | 0/19 · 2947 ms | 0/19 · 105 ms | 5/19 · 128 ms | 5/19 · 240 ms |
| relics_lith.png | 20 | 3/20 · 3522 ms | 2/20 · 81 ms | 2/20 · 131 ms | 2/20 · 224 ms |
| relics_meso.png | 20 | 0/20 · 1602 ms | 1/20 · 85 ms | 5/20 · 131 ms | 5/20 · 214 ms |
| relics_neo_unowned.png | 11 | 0/11 · 1108 ms | 1/11 · 81 ms | 3/11 · 116 ms | 1/11 · 194 ms |
| inv_prime_parts_1.png | 18 | 0/18 · 1332 ms | 1/18 · 84 ms | 5/18 · 172 ms | 8/18 · 278 ms |
| inv_prime_parts_2.png | 18 | 0/18 · 2125 ms | 5/18 · 101 ms | 7/18 · 181 ms | 8/18 · 242 ms |
| inv_prime_parts_3.png | 18 | 0/18 · 2014 ms | 6/18 · 88 ms | 8/18 · 164 ms | 8/18 · 219 ms |
| inv_prime_parts_4_crop.png | 11 | 0/11 · 309 ms | 0/11 · 35 ms | 4/11 · 70 ms | 6/11 · 95 ms |
| inv_warframes_tooltip.png | 17 | 4/17 · 2279 ms | 2/17 · 91 ms | 12/17 · 165 ms | 11/17 · 244 ms |
| inv_warframes_crop.png | 10 | 0/10 · 136 ms | 1/10 · 22 ms | 7/10 · 44 ms | 6/10 · 83 ms |
| inv_weapons_1.png | 17 | 3/17 · 2606 ms | 7/17 · 79 ms | 12/17 · 138 ms | 15/17 · 229 ms |
| inv_weapons_2.png | 17 | 4/17 · 2076 ms | 10/17 · 82 ms | 15/17 · 146 ms | 13/17 · 227 ms |
| inv_weapons_3.png | 18 | 4/18 · 1579 ms | 9/18 · 73 ms | 16/18 · 147 ms | 15/18 · 251 ms |
| inv_weapons_4.png | 18 | 4/18 · 1722 ms | 8/18 · 75 ms | 16/18 · 136 ms | 17/18 · 257 ms |
| inv_weapons_5.png | 18 | 1/18 · 1992 ms | 6/18 · 86 ms | 13/18 · 123 ms | 12/18 · 190 ms |
| inv_weapons_6_tooltip.png | 20 | 6/20 · 2132 ms | 5/20 · 97 ms | 14/20 · 143 ms | 14/20 · 224 ms |
