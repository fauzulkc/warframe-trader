import type { FissureDrop, SquadFissureRound } from './types';
import type { InventoryItem } from '../shared/types';
import { EmbedBuilder } from 'discord.js';
import { BOT_CONFIG } from './config';

class SquadFissureEngine {
  private activeRounds: Map<string, SquadFissureRound> = new Map();
  private readonly ROUND_WINDOW_MS = 40 * 1000; // 40 second squad window

  public recordRelicDrop(
    channelId: string,
    memberId: string,
    memberName: string,
    item: InventoryItem
  ): { round: SquadFissureRound; isNew: boolean } {
    const now = Date.now();
    let currentRound: SquadFissureRound | undefined;

    // Check if there is an active round in this channel within the window
    for (const [id, r] of this.activeRounds.entries()) {
      if (r.channelId === channelId && now - r.startedAt < this.ROUND_WINDOW_MS) {
        currentRound = r;
        break;
      } else if (now - r.startedAt >= this.ROUND_WINDOW_MS) {
        this.activeRounds.delete(id);
      }
    }

    const isNew = !currentRound;
    if (!currentRound) {
      currentRound = {
        id: `fissure_${now}`,
        channelId,
        startedAt: now,
        drops: []
      };
      this.activeRounds.set(currentRound.id, currentRound);
    }

    // Determine rarity and ducats
    const ducats = item.ducatValue || (item.name.includes('Chassis') || item.name.includes('Barrel') ? 15 : item.name.includes('Systems') ? 45 : 100);
    const plat = item.platPrice || (ducats === 100 ? 30 : ducats === 45 ? 8 : 3);
    const rarity: 'Common' | 'Uncommon' | 'Rare' = ducats === 100 ? 'Rare' : ducats === 45 ? 'Uncommon' : 'Common';

    // Calculate pick score
    const score = plat * 2.5 + (ducats / 5) + (item.isVaulted ? 25 : 0) + (rarity === 'Rare' ? 30 : 0);

    // Avoid duplicate member recording in same round
    const existingIdx = currentRound.drops.findIndex(d => d.memberId === memberId && d.slug === item.slug);
    if (existingIdx >= 0) {
      currentRound.drops[existingIdx].score = score;
    } else {
      currentRound.drops.push({
        memberId,
        memberName,
        itemName: item.name,
        slug: item.slug,
        rarity,
        ducats,
        platPrice: plat,
        isVaulted: Boolean(item.isVaulted),
        score
      });
    }

    // Sort drops by score descending
    currentRound.drops.sort((a, b) => b.score - a.score);

    return { round: currentRound, isNew };
  }

  public createRoundEmbed(round: SquadFissureRound): EmbedBuilder {
    const bestDrop = round.drops[0];
    const embed = new EmbedBuilder()
      .setTitle(`⚡ Fissure Crack Round (${round.drops.length}/4 Tenno)`)
      .setColor(bestDrop.rarity === 'Rare' ? BOT_CONFIG.colors.gold : BOT_CONFIG.colors.voidTeal)
      .setDescription(
        round.drops.length > 1
          ? `🏆 **RECOMMENDED PICK:** **${bestDrop.itemName}** from **${bestDrop.memberName}**!\n*Highest market value and ducat return for the squad.*`
          : `*Waiting for squad members to crack relics... (${round.drops.length}/4 recorded)*`
      );

    round.drops.forEach((drop, idx) => {
      const medals = ['🥇', '🥈', '🥉', '4️⃣'];
      const medal = medals[idx] || '•';
      const rarityBadge = drop.rarity === 'Rare' ? '⭐ [GOLD RARE]' : drop.rarity === 'Uncommon' ? '🔹 [SILVER]' : '⚪ [BRONZE]';
      const vaultedBadge = drop.isVaulted ? ' [VAULTED]' : '';
      const marketSlug = drop.slug || drop.itemName.toLowerCase().replace(/[^a-z0-9]+/g, '_');
      const marketUrl = `https://warframe.market/items/${marketSlug}`;

      embed.addFields({
        name: `${medal} ${drop.itemName} — ${drop.memberName}`,
        value: `${rarityBadge}${vaultedBadge} • [warframe.market ↗](${marketUrl})\n💎 **~${drop.platPrice} Plat** | 🪙 **${drop.ducats} Ducats**\nCopy: \`WTS [${drop.itemName}] ${drop.platPrice}p\``,
        inline: false
      });
    });

    embed.setFooter({
      text: `Joshim's Void Gaze • Round window: 40s • Updates dynamically`,
      iconURL: BOT_CONFIG.avatarUrl
    });
    embed.setTimestamp();

    return embed;
  }
}

export const squadFissureEngine = new SquadFissureEngine();
