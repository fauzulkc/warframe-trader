import {
  SlashCommandBuilder,
  ChatInputCommandInteraction,
  ChannelType,
  EmbedBuilder,
  TextChannel
} from 'discord.js';
import { squadStorage } from './storage';
import { squadTradeMatcher } from './trade_matcher';
import { fetchWorldState } from './worldstate';
import { BOT_CONFIG } from './config';
import { catalog } from '../electron/ocr/catalog';

export const joshimCommand = new SlashCommandBuilder()
  .setName('joshim')
  .setDescription('Joshim - The Bishumaik Trader Command Center')
  .addSubcommand(sub =>
    sub
      .setName('register')
      .setDescription('Create your private Warframe trading topic in #warframe-premium')
  )
  .addSubcommand(sub =>
    sub
      .setName('portfolio')
      .setDescription('View your total inventory valuation, ducats, and value changes')
  )
  .addSubcommand(sub =>
    sub
      .setName('vault')
      .setDescription('Inspect your private vault: tracked Rivens, roll quality, and prime inventory')
  )
  .addSubcommand(sub =>
    sub
      .setName('trades')
      .setDescription('Scan for internal squad part-swaps and trade synergies')
  )
  .addSubcommand(sub =>
    sub
      .setName('market')
      .setDescription('Check live market liquidity status and Void Trader windows')
  )
  .addSubcommand(sub =>
    sub
      .setName('sync')
      .setDescription('How to sync your inventory from your desktop companion')
  )
  .addSubcommand(sub =>
    sub
      .setName('untrack')
      .setDescription('Untrack an item by Short ID (e.g. 1), item name, or "last" to undo recent scan')
      .addStringOption(opt =>
        opt
          .setName('target')
          .setDescription('Short ID (e.g. 1), "last" for recent scan, or item name')
          .setRequired(true)
      )
  );

export async function handleJoshimInteraction(interaction: ChatInputCommandInteraction) {
  const subcommand = interaction.options.getSubcommand();

  switch (subcommand) {
    case 'register':
      await handleRegister(interaction);
      break;
    case 'portfolio':
      await handlePortfolio(interaction);
      break;
    case 'vault':
      await handleVault(interaction);
      break;
    case 'trades':
      await handleTrades(interaction);
      break;
    case 'market':
      await handleMarket(interaction);
      break;
    case 'sync':
      await handleSync(interaction);
      break;
    case 'untrack':
      await handleUntrack(interaction);
      break;
    default:
      await interaction.reply({ content: 'Unknown subcommand.', ephemeral: true });
  }
}

async function handleRegister(interaction: ChatInputCommandInteraction) {
  const channel = interaction.channel;
  if (!channel || channel.type !== ChannelType.GuildText) {
    return interaction.reply({
      content: `Please run this command in **#${BOT_CONFIG.premiumChannelName}**!`,
      ephemeral: true
    });
  }

  const username = interaction.user.username;
  const displayName = interaction.user.displayName || username;
  const threadName = `🥋 ${displayName}'s Vault`;

  // Check if thread already exists
  const textChannel = channel as TextChannel;
  const activeThreads = await textChannel.threads.fetchActive();
  let thread = activeThreads.threads.find(t =>
    t.name.toLowerCase().includes(username.toLowerCase()) ||
    t.name.toLowerCase().includes(displayName.toLowerCase())
  );

  if (!thread) {
    try {
      // If the channel is private (like #warframe-premium), threads MUST be PrivateThread
      thread = await textChannel.threads.create({
        name: threadName,
        type: ChannelType.PrivateThread,
        autoArchiveDuration: 10080, // 7 days max
        reason: `Private Bishumaik Trader vault topic for ${displayName}`
      });
      await thread.members.add(interaction.user.id);
    } catch (err: any) {
      // Fallback attempt without explicit type if PrivateThread fails
      try {
        thread = await textChannel.threads.create({
          name: threadName,
          autoArchiveDuration: 10080,
          reason: `Bishumaik Trader vault topic for ${displayName}`
        });
        await thread.members.add(interaction.user.id);
      } catch (err2: any) {
        return interaction.reply({
          content: `Failed creating thread: ${err.message}. \n\n**To fix this:** Go to **#warframe-premium** settings ➔ **Permissions** ➔ add **Warframe-Trader** and enable:\n• **Create Private Threads**\n• **Send Messages in Threads**\n• **Manage Threads**`,
          ephemeral: true
        });
      }
    }
  }

  // Register in storage
  squadStorage.registerMember(interaction.user.id, username, displayName, thread.id);

  // Send greeting in thread
  const welcomeEmbed = new EmbedBuilder()
    .setTitle(`🌟 Welcome to your Bishumaik Vault, ${displayName}!`)
    .setColor(BOT_CONFIG.colors.gold)
    .setDescription(
      `I am **Joshim — The Bishumaik Trader**.\n` +
      `Whenever you take screenshots in Warframe (F6) or drop screenshots here, ` +
      `I will log your relic drops, calculate market plat, protect your unmastered items, ` +
      `and match duplicate parts with your squad members!`
    )
    .addFields(
      { name: '🔑 Your Pairing Key', value: `\`${username.toLowerCase()}\``, inline: true },
      { name: '📍 Dedicated Topic', value: `<#${thread.id}>`, inline: true }
    )
    .setFooter({ text: 'Joshim • Bishumaik Trading Terminal', iconURL: BOT_CONFIG.avatarUrl });

  await thread.send({ embeds: [welcomeEmbed] });

  return interaction.reply({
    content: `✅ Your private Bishumaik topic is ready: <#${thread.id}>!\nUse pairing key \`${username.toLowerCase()}\` in your local app.`,
    ephemeral: true
  });
}

async function handlePortfolio(interaction: ChatInputCommandInteraction) {
  const member = squadStorage.getMember(interaction.user.id);
  if (!member || !member.inventory || member.inventory.length === 0) {
    return interaction.reply({
      content: `No inventory data found for you yet! Take screenshots in-game with the companion app or paste inventory screens in <#${member?.threadId || interaction.channelId}> to populate your portfolio.`,
      ephemeral: true
    });
  }

  let totalPlat = 0;
  let totalDucats = 0;
  for (const item of member.inventory) {
    totalPlat += (item.platPrice || 0) * (item.quantity || 1);
    totalDucats += (item.ducatValue || 0) * (item.quantity || 1);
  }

  // Evaluate Prime Sets
  const primeSets = catalog.evaluatePrimeSets(member.inventory);
  const completeSets = primeSets.filter(s => s.isComplete);

  // Calculate Value Delta if history exists
  let deltaText = 'First scan recorded.';
  if (member.portfolioHistory.length >= 2) {
    const previous = member.portfolioHistory[member.portfolioHistory.length - 2];
    const diff = totalPlat - previous.totalPlat;
    const sign = diff >= 0 ? '+' : '';
    deltaText = `${sign}${diff} Plat compared to previous scan.`;
  }

  const embed = new EmbedBuilder()
    .setTitle(`📊 ${member.displayName}'s Inventory Portfolio`)
    .setColor(BOT_CONFIG.colors.voidTeal)
    .setDescription(`*Bishumaik Ledger Valuation across ${member.inventory.length} tracked items.*`)
    .addFields(
      { name: '💎 Estimated Platinum Value', value: `**~${totalPlat.toLocaleString()} Plat**\n*(${deltaText})*`, inline: true },
      { name: '🪙 Total Ducat Reserve', value: `**${totalDucats.toLocaleString()} Ducats**`, inline: true },
      { name: '📦 Complete Sets Ready to Sell', value: completeSets.length > 0 ? completeSets.map(s => `• **${s.name}** (~${s.completeSetMarketPrice}p)`).join('\n') : '*None yet.*', inline: false }
    );

  // Display Rivens with quality and price in Portfolio
  if (member.rivens && member.rivens.length > 0) {
    const rivenLines = member.rivens.map(r => {
      const stats = r.positiveStats.map(s => s.label).join(', ');
      const curse = r.negativeStat ? ` | 🔻 ${r.negativeStat.label}` : '';
      const price = r.estimatedPlat?.avg || 113;
      return `• 🗡️ **${r.weaponName} ${r.rivenTitle}** \`[Grade ${r.rollGrade} (${r.score}/100)]\` — **~${price}p**\n  *Stats:* ${stats}${curse}\n  *Verdict:* \`${r.verdict}\` | Copy: \`WTS [${r.weaponName} ${r.rivenTitle}] ${price}p\``;
    }).join('\n\n');

    embed.addFields({
      name: `🔮 Tracked Rivens & Roll Quality (${member.rivens.length})`,
      value: rivenLines.slice(0, 1024),
      inline: false
    });
  }

  embed.setFooter({ text: `Joshim's Ledger • Last active: ${new Date(member.lastActive).toLocaleDateString()}` })
    .setTimestamp();

  return interaction.reply({ embeds: [embed] });
}

async function handleVault(interaction: ChatInputCommandInteraction) {
  const member = squadStorage.getMember(interaction.user.id);
  if (!member || !member.inventory || member.inventory.length === 0) {
    return interaction.reply({
      content: `No inventory or rivens tracked in your vault yet! Drop screenshots in your private vault topic <#${member?.threadId || interaction.channelId}> to get started.`,
      ephemeral: true
    });
  }

  let totalPlat = 0;
  let totalDucats = 0;
  for (const item of member.inventory) {
    totalPlat += (item.platPrice || 0) * (item.quantity || 1);
    totalDucats += (item.ducatValue || 0) * (item.quantity || 1);
  }

  const embed = new EmbedBuilder()
    .setTitle(`🥋 ${member.displayName}'s Private Bishumaik Vault`)
    .setColor(BOT_CONFIG.colors.gold)
    .setDescription(
      `💎 **Total Vault Value:** **~${totalPlat.toLocaleString()} Plat** | 🪙 **Ducats:** **${totalDucats.toLocaleString()}**\n` +
      `Tracked Items: **${member.inventory.length}** | Dedicated Topic: <#${member.threadId}>`
    );

  // 1. Detailed Rivens Section with Price Quality
  if (member.rivens && member.rivens.length > 0) {
    const rivenEntries = member.rivens.map(r => {
      const stats = r.positiveStats.map(s => s.label).join(', ');
      const curse = r.negativeStat ? ` | 🔻 ${r.negativeStat.label}` : '';
      const price = r.estimatedPlat?.avg || 113;
      const min = r.estimatedPlat?.min || Math.round(price * 0.75);
      const max = r.estimatedPlat?.max || Math.round(price * 1.5);

      return (
        `🗡️ **${r.weaponName} ${r.rivenTitle}** \`[${r.rollGrade} Roll - ${r.score}/100]\`\n` +
        `• **Market Value:** **~${price} Plat** \`(${min}p - ${max}p)\`\n` +
        `• **Stats:** ${stats}${curse}\n` +
        `• **Specs:** MR ${r.masteryRank || 8} • ${r.rerolls || 0} Kuva rolls • Dispo ${r.disposition || 1.0}x\n` +
        `• **Verdict:** \`${r.verdict}\`\n` +
        `• Trade: \`WTS [${r.weaponName} ${r.rivenTitle}] ${price}p\``
      );
    }).join('\n\n');

    embed.addFields({
      name: `🔮 Tracked Rivens & Roll Quality (${member.rivens.length})`,
      value: rivenEntries.slice(0, 1024),
      inline: false
    });
  }

  // 2. Prime Sets and Parts
  const nonRivenItems = member.inventory.filter(i => i.category !== 'Riven');
  if (nonRivenItems.length > 0) {
    const primeSets = catalog.evaluatePrimeSets(member.inventory);
    const completeSets = primeSets.filter(s => s.isComplete);

    if (completeSets.length > 0) {
      embed.addFields({
        name: '📦 Complete Sets Ready to Sell',
        value: completeSets.map(s => `• **${s.name}** (~${s.completeSetMarketPrice}p)`).join('\n'),
        inline: false
      });
    }

    const itemLines = nonRivenItems.slice(0, 15).map(i => {
      return `• \`#${i.shortId}\` **${i.name}** (x${i.quantity || 1}) — ~${i.platPrice || 0}p | ${i.ducatValue || 0}D`;
    }).join('\n');

    embed.addFields({
      name: `📦 Tracked Inventory Parts (${nonRivenItems.length})`,
      value: itemLines + (nonRivenItems.length > 15 ? `\n*...and ${nonRivenItems.length - 15} more.*` : ''),
      inline: false
    });
  }

  embed.setFooter({
    text: `Joshim's Bishumaik Vault • Run /joshim untrack to remove items`,
    iconURL: BOT_CONFIG.avatarUrl
  });
  embed.setTimestamp();

  return interaction.reply({ embeds: [embed] });
}

async function handleTrades(interaction: ChatInputCommandInteraction) {
  const tradeMatches = squadTradeMatcher.findSquadTradeOpportunities();

  if (tradeMatches.length === 0) {
    return interaction.reply({
      content: '🤝 No internal squad trade overlaps detected right now! As squad members scan more items, cross-player missing part recommendations will appear here.',
      ephemeral: true
    });
  }

  const embed = new EmbedBuilder()
    .setTitle(`🤝 Internal Squad Trade Synergies (${tradeMatches.length} Found)`)
    .setColor(BOT_CONFIG.colors.gold)
    .setDescription(
      `*Joshim cross-referenced all squad members' duplicates against missing unmastered sets:*\n`
    );

  tradeMatches.slice(0, 8).forEach(t => {
    embed.addFields({
      name: `🔄 ${t.fromUser} ➔ ${t.toUser}`,
      value: `Give: **[${t.itemName}]** (~${t.platValue}p)\n*For set:* **${t.targetSet}**\n💡 *${t.reason}*`,
      inline: false
    });
  });

  embed.setFooter({ text: 'Trade internally to complete sets faster without spending Plat!' });

  return interaction.reply({ embeds: [embed] });
}

async function handleMarket(interaction: ChatInputCommandInteraction) {
  await interaction.deferReply();
  const state = await fetchWorldState();
  const baroSec = Math.floor(state.baro.nextArrivalMs / 1000);
  const baroLeaveSec = Math.floor(new Date(state.baro.expiry).getTime() / 1000);
  const baroText = state.baro.active
    ? `**Here now** at \`${state.baro.location}\` — leaves <t:${baroLeaveSec}:R>`
    : `Arriving <t:${baroSec}:R> at \`${state.baro.location}\``;

  const embed = new EmbedBuilder()
    .setTitle('⚡ Origin System Market Intel')
    .setColor(state.marketLiquidity.isPeak ? BOT_CONFIG.colors.gold : BOT_CONFIG.colors.voidTeal)
    .addFields(
      { name: '🕒 Liquidity Status', value: `**${state.marketLiquidity.statusText}**\n${state.marketLiquidity.description}`, inline: false },
      { name: '🪙 Void Trader Baro Ki\'Teer', value: baroText, inline: false },
      { name: '🌀 Active Incarnon Circuit', value: state.weeklyReset.circuitRotation, inline: false }
    )
    .setFooter({ text: 'Joshim • Bishumaik Void Gaze' });

  return interaction.editReply({ embeds: [embed] });
}

async function handleSync(interaction: ChatInputCommandInteraction) {
  const username = interaction.user.username;
  const embed = new EmbedBuilder()
    .setTitle('🔄 How to Sync Your Inventory with Joshim')
    .setColor(BOT_CONFIG.colors.voidTeal)
    .setDescription(
      `You can sync your Warframe inventory in **two easy ways**:\n\n` +
      `**Method 1: Local Desktop Companion App (Automatic)**\n` +
      `1. Run the **Warframe Trader** companion on your PC.\n` +
      `2. Press **F6** (or your screenshot key) while looking at your Inventory, Relic crack screen, or Riven card.\n` +
      `3. The app parses everything instantly and forwards the results to Joshim!\n\n` +
      `**Method 2: Direct Discord Image Drop**\n` +
      `Paste or drag-and-drop your screenshot directly into your private topic thread! Joshim will read it on the fly.`
    )
    .setFooter({ text: `Your pairing key: ${username.toLowerCase()}` });

  return interaction.reply({ embeds: [embed], ephemeral: true });
}

async function handleUntrack(interaction: ChatInputCommandInteraction) {
  const query = (interaction.options.getString('target') || interaction.options.getString('item') || '').toLowerCase().trim();
  const member = squadStorage.getMember(interaction.user.id);

  if (!member || !member.inventory || member.inventory.length === 0) {
    return interaction.reply({ content: 'Your vault has no tracked items to remove.', ephemeral: true });
  }

  // 1. Untrack Last Scan
  if (query === 'last' || query === 'recent') {
    const removed = squadStorage.untrackLastScan(interaction.user.id);
    if (removed.length === 0) {
      return interaction.reply({
        content: '⚠️ No recent scan history found to untrack. You can untrack by item ID (e.g. `/joshim untrack target: 1`) or item name.',
        ephemeral: true
      });
    }

    const listText = removed.map(i => `• **${i.name}** (x${i.quantity || 1})`).join('\n');
    return interaction.reply({
      content: `↩️ **Reverted your last scan! Removed ${removed.length} item(s) from your vault:**\n${listText}\n*Your portfolio values have been updated.*`,
      ephemeral: true
    });
  }

  // 2. Untrack by Short ID (e.g. 1, #1) or Name/Slug
  const cleanQuery = query.replace(/^#/, '');
  const removed = squadStorage.removeItemsFromMember(interaction.user.id, [cleanQuery]);

  if (removed.length === 0) {
    return interaction.reply({
      content: `No tracked items matching **"${query}"** were found in your vault. Check your item Short IDs or run \`/joshim untrack target: last\` to undo your last scan.`,
      ephemeral: true
    });
  }

  const listText = removed.map(i => `• **[#${i.shortId || cleanQuery}] ${i.name}** (x${i.quantity || 1})`).join('\n');
  return interaction.reply({
    content: `🗑️ **Untracked ${removed.length} item(s) from your vault:**\n${listText}\n*Your portfolio values have been updated.*`,
    ephemeral: true
  });
}
