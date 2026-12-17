import { Client, TextChannel, EmbedBuilder } from 'discord.js';
import { fetchWorldState } from './worldstate';
import { squadTradeMatcher } from './trade_matcher';
import { squadStorage } from './storage';
import { BOT_CONFIG } from './config';

export class PinnedIntelService {
  private timer: NodeJS.Timeout | null = null;

  public async updatePinnedIntel(client: Client, channel: TextChannel) {
    try {
      const state = await fetchWorldState();
      const tradeMatches = squadTradeMatcher.findSquadTradeOpportunities().slice(0, 4);

      const embed = new EmbedBuilder()
        .setTitle('⚡ JOSHIM — THE BISHUMAIK TRADER | LIVE INTEL')
        .setColor(state.marketLiquidity.isPeak ? BOT_CONFIG.colors.gold : BOT_CONFIG.colors.voidTeal)
        .setDescription(
          `*Whisperer of the Void. Tracking Origin System market liquidity, Baro Ki'Teer cycles, and internal squad synergies.*`
        );

      // 1. Market Liquidity
      embed.addFields({
        name: `🕒 Market Liquidity: ${state.marketLiquidity.statusText}`,
        value: `${state.marketLiquidity.description}\n*Shift expected at:* \`${state.marketLiquidity.nextPeakChange}\``,
        inline: false
      });

      // 2. Baro Ki'Teer
      const baroArrivalSec = Math.floor(state.baro.nextArrivalMs / 1000);
      const baroStatus = state.baro.active
        ? `🟢 **PRESENT AT RELAY:** \`${state.baro.location}\`\nDeparts: <t:${Math.floor(new Date(state.baro.expiry).getTime() / 1000)}:R>`
        : `⏳ **Arriving:** <t:${baroArrivalSec}:R> (<t:${baroArrivalSec}:F>)\n📍 Destination: \`${state.baro.location}\`\n🌾 *Phase:* **Ducat Preparation Window**`;

      embed.addFields({
        name: `🪙 Baro Ki'Teer Void Trader`,
        value: baroStatus,
        inline: false
      });

      // 3. Weekly Opportunities & Resets
      embed.addFields({
        name: `📅 Weekly Opportunities & Resets`,
        value: `• 🔄 **Reset in:** ${state.weeklyReset.nextResetRelative}\n• 🗡️ **Iron Wake (Palladino):** 35,000 Kuva + 2 Veiled Rivens (10 Riven Slivers)\n• 🌀 **Circuit Incarnon:** \`${state.weeklyReset.circuitRotation}\``,
        inline: false
      });

      // 4. Squad Internal Trades
      if (tradeMatches.length > 0) {
        const tradeLines = tradeMatches.map(t =>
          `• **${t.fromUser}** has duplicate \`${t.itemName}\` ➔ **${t.toUser}** needs for **${t.targetSet}**!`
        ).join('\n');

        embed.addFields({
          name: `🤝 Squad Internal Trade Opportunities (${tradeMatches.length} Pending)`,
          value: tradeLines,
          inline: false
        });
      } else {
        embed.addFields({
          name: `🤝 Squad Internal Trade Opportunities`,
          value: `*No active missing part overlaps. Run \`/joshim sync\` to update squad inventories!*`,
          inline: false
        });
      }

      embed.setFooter({
        text: `Joshim's Bishumaik Ledger • Auto-refreshes every 5m • Use /joshim for commands`,
        iconURL: BOT_CONFIG.avatarUrl
      });
      embed.setTimestamp();

      // Retrieve or create pinned message
      const pinnedInfo = squadStorage.getPinnedIntel();
      let targetMessage = null;

      if (pinnedInfo.messageId && pinnedInfo.channelId === channel.id) {
        try {
          targetMessage = await channel.messages.fetch(pinnedInfo.messageId);
        } catch {
          targetMessage = null;
        }
      }

      if (targetMessage) {
        await targetMessage.edit({ embeds: [embed] });
      } else {
        // Post new message and pin it
        const sent = await channel.send({ embeds: [embed] });
        try {
          await sent.pin();
        } catch (e) {
          console.warn('[PinnedIntel] Could not pin message (missing permission?):', e);
        }
        squadStorage.setPinnedIntel(sent.id, channel.id);
      }
    } catch (err) {
      console.error('[PinnedIntel] Failed updating live board:', err);
    }
  }

  public startAutoRefresh(client: Client, channel: TextChannel) {
    if (this.timer) clearInterval(this.timer);
    // Initial run
    this.updatePinnedIntel(client, channel).catch(err => console.error('[PinnedIntel Initial Error]', err));
    // Refresh every 5 minutes
    this.timer = setInterval(() => {
      this.updatePinnedIntel(client, channel).catch(err => console.error('[PinnedIntel Refresh Error]', err));
    }, 5 * 60 * 1000);
  }

  public stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

export const pinnedIntelService = new PinnedIntelService();
