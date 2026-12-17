import {
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  Message,
  ButtonInteraction
} from 'discord.js';
import { catalog, CatalogItem } from '../electron/ocr/catalog';
import { marketClient, toMarketSlug } from '../electron/market/client';
import { BOT_CONFIG } from './config';
import { squadStorage } from './storage';
import type { InventoryItem, RivenEvaluation } from '../shared/types';
import type { SquadMember } from './types';

export type QuickQueryType =
  | 'PRICE'
  | 'SELL'
  | 'BUY'
  | 'REROLL'
  | 'KEEP'
  | 'WEAPON'
  | 'WEAPON_PRICE'
  | 'WEAPON_LOCATION';

export interface ParsedQuickQuery {
  type: QuickQueryType;
  target?: string;
}

export function parseQuickQuery(text: string): ParsedQuickQuery | null {
  if (!text) return null;
  const trimmed = text.trim();
  if (trimmed.length === 0 || trimmed.length > 80) return null;

  const clean = trimmed.toLowerCase().replace(/[^a-z0-9\s?#]/g, ' ').replace(/\s+/g, ' ').trim();

  // 1. WEAPON_LOCATION: "weapon location?", "location?", "where to farm?", "where does it drop?", "drop?", "location dokrahm"
  let match = clean.match(/^(?:weapon\s*location|location|where\s*to\s*get|where\s*does\s*it\s*drop|where\s*to\s*farm|how\s*to\s*get|drop\s*location|where|farm|drop)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'WEAPON_LOCATION', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:weapon\s*location|location|where|farm|drop)\??$/i);
  if (match) return { type: 'WEAPON_LOCATION', target: match[1]?.trim() || undefined };

  // 2. WEAPON_PRICE: "weapon price?", "base price?", "set price?", "dokrahm weapon price?"
  match = clean.match(/^(?:weapon\s*price|base\s*price|set\s*price)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'WEAPON_PRICE', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:weapon\s*price|base\s*price|set\s*price)\??$/i);
  if (match) return { type: 'WEAPON_PRICE', target: match[1]?.trim() || undefined };

  // 3. REROLL: "reroll?", "roll?", "kuva?", "should i reroll?", "reroll dokrahm?"
  match = clean.match(/^(?:reroll|roll|kuva|should\s*i\s*reroll)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'REROLL', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:reroll|roll|kuva)\??$/i);
  if (match) return { type: 'REROLL', target: match[1]?.trim() || undefined };

  // 4. KEEP: "keep?", "use?", "should i keep?", "keep dokrahm?"
  match = clean.match(/^(?:keep|use|should\s*i\s*keep)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'KEEP', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:keep|use)\??$/i);
  if (match) return { type: 'KEEP', target: match[1]?.trim() || undefined };

  // 5. SELL: "sell?", "wts?", "how to sell?", "sell dokrahm?"
  match = clean.match(/^(?:sell|wts|how\s*to\s*sell)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'SELL', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:sell|wts)\??$/i);
  if (match) return { type: 'SELL', target: match[1]?.trim() || undefined };

  // 6. BUY: "buy?", "wtb?", "how to buy?", "buy dokrahm?"
  match = clean.match(/^(?:buy|wtb|how\s*to\s*buy)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'BUY', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:buy|wtb)\??$/i);
  if (match) return { type: 'BUY', target: match[1]?.trim() || undefined };

  // 7. PRICE: "price?", "plat?", "value?", "worth?", "cost?", "price dokrahm?", "price 1"
  match = clean.match(/^(?:price|plat|value|worth|cost)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'PRICE', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:price|plat|value|worth|cost)\??$/i);
  if (match) return { type: 'PRICE', target: match[1]?.trim() || undefined };

  // 8. WEAPON: "weapon?", "item?", "stats?", "details?", "info?", "weapon dokrahm?"
  match = clean.match(/^(?:weapon|item|stats|details|info)(?:\s+(.+?))?\??$/i);
  if (match) return { type: 'WEAPON', target: match[1]?.trim() || undefined };

  match = clean.match(/^(.+?)\s+(?:weapon|stats|details|info)\??$/i);
  if (match) return { type: 'WEAPON', target: match[1]?.trim() || undefined };

  return null;
}

export function detectQuickQuery(text: string): QuickQueryType | null {
  const parsed = parseQuickQuery(text);
  return parsed ? parsed.type : null;
}

export function resolveTarget(
  member: SquadMember,
  targetType?: 'riven' | 'item',
  targetKey?: string,
  queryType?: QuickQueryType
): { riven?: RivenEvaluation; item?: InventoryItem } | null {
  // If query is specifically REROLL, it must be a Riven
  if (queryType === 'REROLL') {
    if (targetKey) {
      const cleanKey = targetKey.toLowerCase().trim();
      const matchRiven = member.rivens?.find(
        r => r.weaponName.toLowerCase().includes(cleanKey) ||
             (r.rivenTitle && r.rivenTitle.toLowerCase().includes(cleanKey))
      );
      if (matchRiven) return { riven: matchRiven };
    }
    if (member.rivens && member.rivens.length > 0) {
      return { riven: member.rivens[member.rivens.length - 1] };
    }
  }

  // If a targetKey is explicitly supplied
  if (targetKey) {
    const cleanKey = targetKey.toLowerCase().replace(/^#/, '').trim();

    // Check by inventory shortId (e.g. "1", "2")
    const byShortId = member.inventory?.find(i => i.shortId === cleanKey);
    if (byShortId) return { item: byShortId };

    // If targetType is 'riven'
    if (targetType === 'riven') {
      const matchRiven = member.rivens?.find(
        r => r.weaponName.toLowerCase().includes(cleanKey) ||
             (r.rivenTitle && r.rivenTitle.toLowerCase().includes(cleanKey))
      );
      if (matchRiven) return { riven: matchRiven };
      if (member.rivens && member.rivens.length > 0) {
        return { riven: member.rivens[member.rivens.length - 1] };
      }
    }

    // If targetType is 'item'
    if (targetType === 'item') {
      const matchItem = member.inventory?.find(
        i => i.name.toLowerCase().includes(cleanKey) ||
             (i.slug && i.slug.toLowerCase().includes(cleanKey))
      );
      if (matchItem) return { item: matchItem };
      if (member.inventory && member.inventory.length > 0) {
        return { item: member.inventory[member.inventory.length - 1] };
      }
    }

    // If targetType wasn't specified, check rivens then items
    const matchRiven = member.rivens?.find(
      r => r.weaponName.toLowerCase().includes(cleanKey) ||
           (r.rivenTitle && r.rivenTitle.toLowerCase().includes(cleanKey))
    );
    if (matchRiven) return { riven: matchRiven };

    const matchItem = member.inventory?.find(
      i => i.name.toLowerCase().includes(cleanKey) ||
           (i.slug && i.slug.toLowerCase().includes(cleanKey))
    );
    if (matchItem) return { item: matchItem };
  }

  // If targetType is specified without a matching key
  if (targetType === 'riven') {
    if (member.rivens && member.rivens.length > 0) {
      return { riven: member.rivens[member.rivens.length - 1] };
    }
  }

  if (targetType === 'item') {
    if (member.inventory && member.inventory.length > 0) {
      if (member.lastScanSlugs && member.lastScanSlugs.length > 0) {
        const lastScanned = member.inventory.find(i =>
          member.lastScanSlugs?.includes((i.slug || i.name).toLowerCase())
        );
        if (lastScanned) return { item: lastScanned };
      }
      return { item: member.inventory[member.inventory.length - 1] };
    }
  }

  // Fallback: Check if user has rivens vs items
  if (member.rivens && member.rivens.length > 0) {
    return { riven: member.rivens[member.rivens.length - 1] };
  }
  if (member.inventory && member.inventory.length > 0) {
    if (member.lastScanSlugs && member.lastScanSlugs.length > 0) {
      const lastScanned = member.inventory.find(i =>
        member.lastScanSlugs?.includes((i.slug || i.name).toLowerCase())
      );
      if (lastScanned) return { item: lastScanned };
    }
    return { item: member.inventory[member.inventory.length - 1] };
  }

  return null;
}

export function createQuickQueryButtons(targetId: string, isRiven: boolean = true): ActionRowBuilder<ButtonBuilder>[] {
  const safeTargetId = targetId.slice(0, 60);
  const row1 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`quick:PRICE:${safeTargetId}`)
      .setLabel('💰 Price?')
      .setStyle(ButtonStyle.Primary),
    new ButtonBuilder()
      .setCustomId(`quick:SELL:${safeTargetId}`)
      .setLabel('📈 Sell?')
      .setStyle(ButtonStyle.Success),
    new ButtonBuilder()
      .setCustomId(`quick:BUY:${safeTargetId}`)
      .setLabel('📉 Buy?')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quick:REROLL:${safeTargetId}`)
      .setLabel('🎲 Reroll?')
      .setStyle(isRiven ? ButtonStyle.Danger : ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quick:KEEP:${safeTargetId}`)
      .setLabel('💎 Keep?')
      .setStyle(ButtonStyle.Primary)
  );

  const row2 = new ActionRowBuilder<ButtonBuilder>().addComponents(
    new ButtonBuilder()
      .setCustomId(`quick:WEAPON:${safeTargetId}`)
      .setLabel('🗡️ Weapon?')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quick:WEAPON_PRICE:${safeTargetId}`)
      .setLabel('💵 Weapon Price?')
      .setStyle(ButtonStyle.Secondary),
    new ButtonBuilder()
      .setCustomId(`quick:WEAPON_LOCATION:${safeTargetId}`)
      .setLabel('📍 Location?')
      .setStyle(ButtonStyle.Secondary)
  );

  return [row1, row2];
}

export class QuickQueriesEngine {
  /**
   * Process a quick query on a Riven Evaluation
   */
  public async handleRivenQuery(
    queryType: QuickQueryType,
    riven: RivenEvaluation,
    ownerName: string
  ): Promise<EmbedBuilder> {
    const estPlat = riven.estimatedPlat?.avg || 113;
    const minPlat = riven.estimatedPlat?.min || Math.round(estPlat * 0.75);
    const maxPlat = riven.estimatedPlat?.max || Math.round(estPlat * 1.5);
    const catWeapon = catalog.findExact(riven.weaponName) || catalog.findFuzzy(riven.weaponName, 0.75)?.item;

    switch (queryType) {
      case 'PRICE': {
        const embed = new EmbedBuilder()
          .setTitle(`💰 Price Valuation: ${riven.weaponName} ${riven.rivenTitle}`)
          .setColor(BOT_CONFIG.colors.gold)
          .setDescription(`Valuation for **${ownerName}'s** Riven:`)
          .addFields(
            { name: '💎 Estimated Market Price', value: `**~${estPlat.toLocaleString()} Plat**\nRange: \`${minPlat}p - ${maxPlat}p\``, inline: true },
            { name: '🎯 Roll Grade', value: `\`${riven.rollGrade} (${riven.score}/100)\``, inline: true },
            { name: '⚖️ Verdict', value: `\`${riven.verdict}\``, inline: true },
            { name: '💡 Valuation Insight', value: riven.explanation || 'Solid roll with good trade viability.', inline: false }
          )
          .setFooter({ text: 'Joshim • Bishumaik Valuation' });
        return embed;
      }

      case 'SELL': {
        const tradeText = `WTS [${riven.weaponName} ${riven.rivenTitle}] ${estPlat}p`;
        const embed = new EmbedBuilder()
          .setTitle(`📈 How & Where to Sell: ${riven.weaponName} ${riven.rivenTitle}`)
          .setColor(BOT_CONFIG.colors.successGreen)
          .setDescription(`**Recommended Listing & Direct Trade-Chat Copy:**`)
          .addFields(
            { name: '📋 In-Game Trade Chat Direct Copy', value: `\`\`\`fix\n${tradeText}\n\`\`\`\n*Click box above to copy instantly.*`, inline: false },
            { name: '🌐 Warframe.market Listing Advice', value: `List in **Riven Auctions** with:\n• **Buyout Price:** \`${estPlat}p\`\n• **Minimum Offer:** \`${minPlat}p\`\n• **Direct Link:** [warframe.market ↗](https://warframe.market/auctions)`, inline: false },
            { name: '🕒 Liquidity Recommendation', value: riven.score >= 80 ? '🔥 **High Liquidity:** God/Strong roll with Crit/Status synergy. Will sell quickly during peak market hours.' : '⚖️ **Moderate Liquidity:** Consider setting buyout near min price for quicker turnover.', inline: false }
          )
          .setFooter({ text: 'Joshim • Bishumaik Trade Advisory' });
        return embed;
      }

      case 'BUY': {
        const buyText = `WTB [${riven.weaponName} ${riven.rivenTitle}] ${Math.max(1, Math.round(estPlat * 0.75))}p`;
        const unrollBuy = `WTB [${riven.weaponName}] Riven Unrolled/Trash 50p`;
        const embed = new EmbedBuilder()
          .setTitle(`📉 Buy / Margin Flip: ${riven.weaponName} Riven`)
          .setColor(BOT_CONFIG.colors.voidTeal)
          .addFields(
            { name: '📋 Buyer Trade Chat Copy', value: `\`\`\`fix\n${buyText}\n\`\`\``, inline: false },
            { name: '🪙 Kuva Flipping Opportunity', value: `\`\`\`fix\n${unrollBuy}\n\`\`\`\nAcquire unrolled/trash ${riven.weaponName} rivens for **~50–65p**, roll for Crit Chance, Critical Damage, or Multishot, and resell for **150–300p+**!`, inline: false }
          )
          .setFooter({ text: 'Joshim • Bishumaik Margin Trading' });
        return embed;
      }

      case 'REROLL': {
        const isGodRoll = riven.rollGrade === 'S+' || riven.rollGrade === 'S' || riven.rollGrade === 'A' || riven.score >= 80;
        const embed = new EmbedBuilder()
          .setTitle(`🎲 Kuva Reroll Advisory: ${riven.weaponName} ${riven.rivenTitle}`)
          .setColor(isGodRoll ? BOT_CONFIG.colors.alertRed : BOT_CONFIG.colors.successGreen)
          .setDescription(
            isGodRoll
              ? `🚫 **DO NOT REROLL THIS RIVEN!**\n\n` +
                `This card is an **${riven.rollGrade} Grade Roll (${riven.score}/100)** with excellent stat synergy. ` +
                `Rerolling this mod would wipe out an elite roll and destroy **~${estPlat} Plat** in trade value!`
              : `🔄 **YES, REROLL WITH KUVA!**\n\n` +
                `Current quality is **${riven.rollGrade} (${riven.score}/100)**. ` +
                `Take this card to your Mod Station (Kuva Cycle) to roll for high-tier stats.`
          )
          .addFields(
            {
              name: '🎯 Ideal Stats to Fish For',
              value: '• **Critical Chance** (S Tier)\n• **Critical Damage** (S Tier)\n• **Multishot / Melee Damage** (A Tier)\n• **Range / Attack Speed** (A Tier)\n• **Harmless Curse:** Zoom, Recoil, Max Ammo, -Corpus, -Infested',
              inline: false
            },
            {
              name: '⚠️ Harmful Curses to Avoid',
              value: '-Base Damage, -Critical Chance, -Critical Damage, -Multishot, -Attack Speed/Fire Rate.',
              inline: false
            }
          )
          .setFooter({ text: `Reroll Count: ${riven.rerolls || 0} • Kuva Cycle` });
        return embed;
      }

      case 'KEEP': {
        const isKeep = riven.score >= 70;
        const embed = new EmbedBuilder()
          .setTitle(`💎 Keep or Sell: ${riven.weaponName} ${riven.rivenTitle}`)
          .setColor(isKeep ? BOT_CONFIG.colors.gold : BOT_CONFIG.colors.silver)
          .setDescription(
            `**Verdict:** \`${riven.verdict}\` (${riven.rollGrade} Roll - ${riven.score}/100)\n\n` +
            (isKeep
              ? `• **Keep for Personal Arsenal:** If you actively enjoy ${riven.weaponName}, **keep it!** This roll delivers devastating damage scaling with ${riven.positiveStats.map(s => s.stat).join(' + ')}.\n\n` +
                `• **Sell for Platinum:** If you don't frequently use ${riven.weaponName}, **sell it!** It is worth **~${estPlat} Plat** on the market right now.`
              : `• **Do Not Keep As-Is:** Low stat synergy. Reroll with Kuva before equipping or sell as unrolled/reroll fodder.`)
          )
          .setFooter({ text: 'Joshim • Bishumaik Arsenal Advisor' });
        return embed;
      }

      case 'WEAPON': {
        const weaponType = catWeapon?.type || (catWeapon as any)?.tags?.join(', ') || catWeapon?.category || 'Weapon';
        const dispo = catWeapon?.disposition || (catWeapon as any)?.omegaAttenuation || 1.2;
        const dispoDots = '●'.repeat(Math.min(5, Math.max(1, Math.round(dispo * 3.3)))) + '○'.repeat(Math.max(0, 5 - Math.round(dispo * 3.3)));

        const embed = new EmbedBuilder()
          .setTitle(`🗡️ Weapon Intel: ${riven.weaponName}`)
          .setColor(BOT_CONFIG.colors.voidTeal)
          .setDescription(`Codex & combat specifications for **${riven.weaponName}**:`)
          .addFields(
            { name: '🏷️ Weapon Type', value: `\`${weaponType}\``, inline: true },
            { name: '🎖️ Mastery Rank', value: `\`MR ${catWeapon?.masteryReq || riven.masteryRank || 0}\``, inline: true },
            { name: '🔮 Riven Disposition', value: `\`${dispo}x\` (${dispoDots})`, inline: true }
          );

        if (catWeapon && (catWeapon as any).attacks && (catWeapon as any).attacks.length > 0) {
          const atk = (catWeapon as any).attacks[0];
          const crit = atk.crit_chance || Math.round((catWeapon.criticalChance || 0) * 100);
          const mult = atk.crit_mult || catWeapon.criticalMultiplier || 2.0;
          const status = atk.status_chance || Math.round((catWeapon.procChance || 0) * 100);
          embed.addFields({
            name: '⚔️ Combat Performance',
            value: `• **Critical Chance:** \`${crit}%\`\n• **Critical Multiplier:** \`${mult}x\`\n• **Status Chance:** \`${status}%\``,
            inline: false
          });
        }

        if (catWeapon?.wikiaUrl) {
          embed.addFields({ name: '📖 Warframe Wiki', value: `[Read full wiki guide ↗](${catWeapon.wikiaUrl})`, inline: false });
        }

        embed.setFooter({ text: 'Joshim • Bishumaik Weapon Intel' });
        return embed;
      }

      case 'WEAPON_PRICE': {
        const isZaw = (catWeapon as any)?.tags?.includes('Zaw') || catWeapon?.type === 'Zaw Component';
        const isKitgun = (catWeapon as any)?.tags?.includes('Kitgun') || catWeapon?.type === 'Kitgun Component';

        const embed = new EmbedBuilder()
          .setTitle(`💵 Base Weapon Pricing: ${riven.weaponName}`)
          .setColor(BOT_CONFIG.colors.gold);

        if (isZaw) {
          embed.setDescription(
            `**${riven.weaponName}** is an **Ostron Modular Zaw Strike**.\n\n` +
            `• **Base Strike Blueprint:** **5,000 Ostron Standing** from Hok in Cetus.\n` +
            `• **Tradability:** Assembled Zaws cannot be traded directly between players.\n` +
            `• **Riven Market Value:** Unrolled/veiled ${riven.weaponName} rivens trade for **~50–65p**; God rolls reach **250–500p+**!`
          );
        } else if (isKitgun) {
          embed.setDescription(
            `**${riven.weaponName}** is a **Solaris Modular Kitgun Chamber**.\n\n` +
            `• **Chamber Blueprint:** Purchased from Rude Zuud in Fortuna for Solaris Standing.\n` +
            `• **Riven Market Value:** ~40–60p unrolled.`
          );
        } else if (catWeapon?.isPrime) {
          const marketSlug = toMarketSlug(catWeapon.name);
          embed.setDescription(
            `**${riven.weaponName}** is a **Prime Weapon**.\n\n` +
            `• **Market Slug:** \`${marketSlug}\`\n` +
            `• **Full Set Price:** ~60–100p on [warframe.market](https://warframe.market/items/${marketSlug})\n` +
            `• **Veiled Riven:** ~40–60p unrolled.`
          );
        } else {
          embed.setDescription(
            `**${riven.weaponName}** is a standard arsenal weapon.\n\n` +
            `• **Market Price:** Market weapons are crafted from blueprints (Market credits, Dojo Labs, or drops).\n` +
            `• **Veiled Riven Baseline:** ~30–50p unrolled.`
          );
        }

        embed.setFooter({ text: 'Joshim • Bishumaik Market Valuation' });
        return embed;
      }

      case 'WEAPON_LOCATION': {
        const isZaw = (catWeapon as any)?.tags?.includes('Zaw') || catWeapon?.type === 'Zaw Component';
        const isKitgun = (catWeapon as any)?.tags?.includes('Kitgun') || catWeapon?.type === 'Kitgun Component';

        const embed = new EmbedBuilder()
          .setTitle(`📍 How & Where to Obtain: ${riven.weaponName}`)
          .setColor(BOT_CONFIG.colors.voidTeal);

        if (isZaw) {
          embed.setDescription(
            `📍 **Acquisition Location for ${riven.weaponName}:**\n\n` +
            `1. Travel to **Cetus on Earth**.\n` +
            `2. Fast-travel to **Hok at Hok's Anvil**.\n` +
            `3. Purchase the **${riven.weaponName} Strike Blueprint** for **5,000 Ostron Standing** (Requires Rank 3: Trusted with the Ostrons).\n` +
            `4. Forge in your ship's Foundry (1 hr craft time) using Plains of Eidolon materials (Fish Scales, Gems, Alloys).\n` +
            `5. Return to Hok with a **Grip** (e.g. Shtung/Kroostra) and **Link** (e.g. Vargeet II Jai) to assemble your Zaw!`
          );
        } else if (isKitgun) {
          embed.setDescription(
            `📍 **Acquisition Location for ${riven.weaponName}:**\n\n` +
            `1. Travel to **Fortuna on Venus**.\n` +
            `2. Visit **Rude Zuud**.\n` +
            `3. Purchase the **${riven.weaponName} Chamber Blueprint** for Solaris United Standing.\n` +
            `4. Forge in your Foundry and assemble with a Grip and Loader.`
          );
        } else if (catWeapon?.isPrime) {
          embed.setDescription(
            `📍 **Acquisition Location for ${riven.weaponName}:**\n\n` +
            `• **Void Relics:** Drops from Lith, Meso, Neo, and Axi Void Relics in Fissure missions.\n` +
            `• **Vault Status:** ${catWeapon.vaulted ? '🔒 **VAULTED.** Relics only obtainable via Prime Resurgence (Varzia in Maroo\'s Bazaar) or trading other players.' : '🟢 **UNVAULTED.** Relics are currently in the active drop tables!'}`
          );
        } else {
          embed.setDescription(
            `📍 **Acquisition Location for ${riven.weaponName}:**\n\n` +
            `Check the in-game Market for credit blueprints, Clan Dojo Research Labs (Tenno, Chem, Energy, Bio), or invasion/boss drop tables.`
          );
        }

        embed.setFooter({ text: 'Joshim • Bishumaik Cartography' });
        return embed;
      }
    }
  }

  /**
   * Process a quick query on a Standard Inventory / Prime Item
   */
  public async handleItemQuery(
    queryType: QuickQueryType,
    item: InventoryItem,
    ownerName: string
  ): Promise<EmbedBuilder> {
    const plat = item.platPrice || (item.ducatValue === 100 ? 25 : item.ducatValue === 45 ? 6 : 2);
    const buyPlat = Math.max(1, Math.round(plat * 0.75));
    const marketSlug = toMarketSlug(item.slug || item.name);
    const catItem = catalog.findBySlug(item.slug || '') || catalog.findExact(item.name);

    switch (queryType) {
      case 'PRICE': {
        const embed = new EmbedBuilder()
          .setTitle(`💰 Price Valuation: ${item.name}`)
          .setColor(BOT_CONFIG.colors.gold)
          .addFields(
            { name: '💎 Platinum Value', value: `**~${plat} Plat**`, inline: true },
            { name: '🪙 Ducat Value', value: `**${item.ducatValue || 0} Ducats**`, inline: true },
            { name: '📦 Quantity Owned', value: `**x${item.quantity || 1}**`, inline: true },
            { name: '🌐 Warframe.market', value: `[View Live Market Orders ↗](https://warframe.market/items/${marketSlug})`, inline: false }
          )
          .setFooter({ text: 'Joshim • Bishumaik Valuation' });
        return embed;
      }

      case 'SELL': {
        const tradeText = `WTS [${item.name}] ${plat}p`;
        const embed = new EmbedBuilder()
          .setTitle(`📈 Sell Order: ${item.name}`)
          .setColor(BOT_CONFIG.colors.successGreen)
          .addFields(
            { name: '📋 In-Game Trade Chat Direct Copy', value: `\`\`\`fix\n${tradeText}\n\`\`\``, inline: false },
            { name: '🌐 Warframe.market Listing', value: `Post as seller at **${plat} Plat** on [warframe.market ↗](https://warframe.market/items/${marketSlug})`, inline: false }
          )
          .setFooter({ text: 'Joshim • Bishumaik Trade Advisory' });
        return embed;
      }

      case 'BUY': {
        const tradeText = `WTB [${item.name}] ${buyPlat}p`;
        const embed = new EmbedBuilder()
          .setTitle(`📉 Buy Order: ${item.name}`)
          .setColor(BOT_CONFIG.colors.voidTeal)
          .addFields(
            { name: '📋 In-Game Trade Chat Direct Copy', value: `\`\`\`fix\n${tradeText}\n\`\`\``, inline: false },
            { name: '🪙 Margin Buy Target', value: `Targeting **${buyPlat} Plat** allows a **~${plat - buyPlat}p** resale profit margin!`, inline: false }
          )
          .setFooter({ text: 'Joshim • Bishumaik Margin Trading' });
        return embed;
      }

      case 'REROLL': {
        const embed = new EmbedBuilder()
          .setTitle(`🎲 Reroll Inquiry: ${item.name}`)
          .setColor(BOT_CONFIG.colors.silver)
          .setDescription(`ℹ️ **${item.name}** is an inventory item / prime component, not a Riven Mod!\nOnly Riven cards can be rerolled with Kuva in the Mod Station.`)
          .setFooter({ text: 'Joshim • Bishumaik Mod Station' });
        return embed;
      }

      case 'KEEP': {
        const isMastered = Boolean(item.isMastered);
        const embed = new EmbedBuilder()
          .setTitle(`💎 Keep or Sell: ${item.name}`)
          .setColor(isMastered ? BOT_CONFIG.colors.successGreen : BOT_CONFIG.colors.alertRed)
          .setDescription(
            isMastered
              ? `✅ **SAFE TO SELL OR MELT:** You already have **${item.name}** mastered! Sell for **~${plat} Plat** or exchange for **${item.ducatValue || 0} Ducats** at Baro Ki'Teer's kiosk.`
              : `🛡️ **MASTERY PROTECTION: KEEP THIS ITEM!** You have not mastered this item yet. Build it in your Foundry to gain Mastery Rank XP before selling duplicates!`
          )
          .setFooter({ text: 'Joshim • Bishumaik Mastery Guardian' });
        return embed;
      }

      case 'WEAPON': {
        const embed = new EmbedBuilder()
          .setTitle(`📦 Item Information: ${item.name}`)
          .setColor(BOT_CONFIG.colors.voidTeal)
          .addFields(
            { name: '🏷️ Category', value: `\`${item.category}\``, inline: true },
            { name: '🪙 Ducats', value: `\`${item.ducatValue || 0} D\``, inline: true },
            { name: '🔒 Vault Status', value: item.isVaulted ? '🔒 `Vaulted`' : '🟢 `Unvaulted`', inline: true }
          )
          .setFooter({ text: 'Joshim • Bishumaik Item Codex' });
        return embed;
      }

      case 'WEAPON_PRICE': {
        const embed = new EmbedBuilder()
          .setTitle(`💵 Full Set & Component Valuation: ${item.name}`)
          .setColor(BOT_CONFIG.colors.gold)
          .addFields(
            { name: '🔹 Component Price', value: `**~${plat} Plat**`, inline: true },
            { name: '🪙 Ducats', value: `**${item.ducatValue || 0} Ducats**`, inline: true }
          )
          .setFooter({ text: 'Joshim • Bishumaik Ledger' });
        return embed;
      }

      case 'WEAPON_LOCATION': {
        const embed = new EmbedBuilder()
          .setTitle(`📍 How & Where to Obtain: ${item.name}`)
          .setColor(BOT_CONFIG.colors.voidTeal);

        if (catItem?.drops && catItem.drops.length > 0) {
          const relicList = catItem.drops
            .slice(0, 8)
            .map(d => `• **${d.location}** (${d.rarity || 'Drop'})`)
            .join('\n');
          embed.setDescription(
            `📍 **Relic Sources for ${item.name}:**\n${relicList}\n\n` +
            `• **Vault Status:** ${item.isVaulted ? '🔒 **VAULTED.** Relics only obtainable via Prime Resurgence or trading players.' : '🟢 **UNVAULTED.** Relics are actively dropping in missions!'}`
          );
        } else {
          embed.setDescription(
            `📍 **Acquisition for ${item.name}:**\n` +
            `Check Void Fissure missions or the in-game Codex for active Relic drop locations.`
          );
        }

        embed.setFooter({ text: 'Joshim • Bishumaik Cartography' });
        return embed;
      }
    }
  }
}

export const quickQueriesEngine = new QuickQueriesEngine();
