import { EmbedBuilder, TextChannel } from 'discord.js';
import type { RivenEvaluation } from '../shared/types';
import { BOT_CONFIG } from './config';
import { squadTradeMatcher } from './trade_matcher';
import { createQuickQueryButtons } from './quick_queries';

export class RivenEngine {
  public createRivenEvaluationEmbed(
    riven: RivenEvaluation,
    ownerName: string,
    isPrivateVault: boolean = false
  ): EmbedBuilder {
    const isHighTier =
      riven.rollGrade === 'S+' ||
      riven.rollGrade === 'S' ||
      riven.rollGrade === 'A' ||
      (riven.score !== undefined && riven.score >= 80);

    const estPlat = riven.estimatedPlat?.avg || 113;
    const minPlat = riven.estimatedPlat?.min || Math.round(estPlat * 0.75);
    const maxPlat = riven.estimatedPlat?.max || Math.round(estPlat * 1.5);

    let verdictDisplay = 'Viable Roll';
    if (riven.verdict === 'KEEP_AND_SELL') verdictDisplay = '💎 Keep & Sell (High Value)';
    else if (riven.verdict === 'USE_IN_BUILD') verdictDisplay = '⚡ Use in Build (Synergistic)';
    else if (riven.verdict === 'REROLL') verdictDisplay = '🔄 Reroll with Kuva';

    const titlePrefix = isPrivateVault
      ? '🔮 Private Vault Riven:'
      : (isHighTier ? '🚨 GOD-ROLL RIVEN ALERT:' : '🗡️ Riven Parsed:');

    const embed = new EmbedBuilder()
      .setTitle(`${titlePrefix} ${riven.weaponName} ${riven.rivenTitle}`)
      .setColor(isHighTier ? BOT_CONFIG.colors.rivenPurple : BOT_CONFIG.colors.gold)
      .setDescription(
        `Owner: **${ownerName}**\n` +
        `💎 **Est. Market Value:** **~${estPlat.toLocaleString()} Plat** \`(Range: ${minPlat}p - ${maxPlat}p)\`\n` +
        `🎯 **Quality Grade:** \`${riven.rollGrade || 'B'} Roll (${riven.score || 70}/100)\` — **Verdict:** *${verdictDisplay}*`
      )
      .addFields({
        name: '📊 Riven Specifications',
        value: `• **Disposition:** \`${riven.disposition ? `${riven.disposition}x` : '1.0x'}\` | **MR Requirement:** \`MR ${riven.masteryRank || 8}\` | **Rerolls:** \`${riven.rerolls || 0} Kuva rolls\``,
        inline: false
      });

    if (riven.positiveStats && riven.positiveStats.length > 0) {
      const statsList = riven.positiveStats
        .map(s => `• **${s.label || `+${s.value}% ${s.stat}`}** \`[Tier ${s.tier}]\``)
        .join('\n');
      embed.addFields({
        name: '✨ Positive Stats',
        value: statsList,
        inline: true
      });
    }

    if (riven.negativeStat) {
      const negLabel = riven.negativeStat.label || `-${Math.abs(riven.negativeStat.value)}% ${riven.negativeStat.stat}`;
      const curseDesc = riven.negativeStat.isHarmless
        ? '✅ **Harmless/Situational Curse** (+25% stat values boost!)'
        : '⚠️ **Harmful Curse**';
      embed.addFields({
        name: '🔻 Curse / Negative',
        value: `• **${negLabel}**\n${curseDesc}`,
        inline: true
      });
    }

    embed.addFields({
      name: '💡 Roll Analysis & Trade Chat',
      value: `*${riven.explanation || 'Solid roll for personal arsenal usage or niche trading.'}*\n\n📋 **Trade Chat Direct Copy:**\n\`WTS [${riven.weaponName} ${riven.rivenTitle}] ${estPlat}p\``,
      inline: false
    });

    embed.setFooter({
      text: `Joshim's Bishumaik Vault • ${riven.weaponName} • Click code box to copy trade text`,
      iconURL: BOT_CONFIG.avatarUrl
    });
    embed.setTimestamp();

    return embed;
  }

  public async announceRiven(
    channel: any,
    ownerName: string,
    ownerId: string,
    riven: RivenEvaluation,
    isPrivateVault: boolean = false
  ) {
    const embed = this.createRivenEvaluationEmbed(riven, ownerName, isPrivateVault);
    const targetId = `${ownerId}:riven:${riven.weaponName || 'unknown'}`;
    const buttons = createQuickQueryButtons(targetId, true);
    await channel.send({ embeds: [embed], components: buttons });

    // If announced to public channel, also check for internal riven trade matches
    if (!isPrivateVault) {
      const matches = squadTradeMatcher.findRivenSquadMatches(ownerId, riven);
      for (const match of matches) {
        const matchEmbed = new EmbedBuilder()
          .setTitle('🎯 Internal Riven Match Alert!')
          .setColor(BOT_CONFIG.colors.voidTeal)
          .setDescription(
            `Hey <@${match.interestedId}>, **${ownerName}** just rolled a riven for **${match.weaponName}**!\n` +
            `You have **${match.weaponName}** in your active arsenal. Consider offering an internal trade or plat before it goes on Warframe.market!`
          );

        await channel.send({ embeds: [matchEmbed] });
      }
    }
  }
}

export const rivenEngine = new RivenEngine();
