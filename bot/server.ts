import {
  Client,
  GatewayIntentBits,
  REST,
  Routes,
  ChannelType,
  TextChannel,
  Message,
  EmbedBuilder,
  ActionRowBuilder,
  ButtonBuilder,
  ButtonStyle,
  StringSelectMenuBuilder
} from 'discord.js';
import http from 'http';
import fs from 'fs';
import path from 'path';
import { BOT_CONFIG } from './config';
import { joshimCommand, handleJoshimInteraction } from './commands';
import { pinnedIntelService } from './pinned_intel';
import { squadStorage } from './storage';
import { squadFissureEngine } from './fissure_engine';
import { rivenEngine } from './riven_engine';
import { squadTradeMatcher } from './trade_matcher';
import { queueForDesktop, listInbox, ackInbox } from './desktop_inbox';
import { parseScreenshot } from '../electron/ocr/parser';
import { initDatabase } from '../electron/db/database';
import {
  parseQuickQuery,
  createQuickQueryButtons,
  quickQueriesEngine,
  resolveTarget,
  QuickQueryType,
  ParsedQuickQuery
} from './quick_queries';
import type { SquadMember } from './types';
import type { InventoryItem } from '../shared/types';
import { parseTradeMessage, type TradeRecord } from '../shared/trades';
import { catalog } from '../electron/ocr/catalog';
import { marketClient, toMarketSlug } from '../electron/market/client';
import { marketRank } from '../electron/market/item_rank';

process.on('unhandledRejection', (reason, promise) => {
  console.error('[Joshim] Unhandled Rejection at:', promise, 'reason:', reason);
});

process.on('uncaughtException', (err) => {
  console.error('[Joshim] Uncaught Exception:', err);
});

const client = new Client({
  intents: [
    GatewayIntentBits.Guilds,
    GatewayIntentBits.GuildMessages,
    GatewayIntentBits.MessageContent
  ]
});

// REST instance for registering slash commands
const rest = new REST({ version: '10' }).setToken(BOT_CONFIG.token);

async function registerSlashCommands() {
  try {
    console.log('[Joshim] Registering /joshim slash commands...');
    await rest.put(
      Routes.applicationCommands(BOT_CONFIG.clientId),
      { body: [joshimCommand.toJSON()] }
    );
    console.log('[Joshim] Slash commands successfully registered globally.');
  } catch (err) {
    console.error('[Joshim] Error registering slash commands:', err);
  }
}

client.once('ready', async () => {
  console.log(`[Joshim] Online as ${client.user?.tag} — The Bishumaik Trader is watchful.`);

  // 1. Initialize local SQLite Database for OCR Parser
  try {
    // Separate vault so squad members' scans never land in the desktop owner's inventory.
    await initDatabase({ dataDir: path.join(process.cwd(), 'data', 'bot-vault') });
    console.log('[Joshim] SQLite database initialized successfully.');
  } catch (dbErr) {
    console.error('[Joshim] SQLite init error:', dbErr);
  }

  // 2. Register slash commands
  await registerSlashCommands();

  // Find #warframe-premium channel
  let premiumChannel: TextChannel | null = null;
  for (const guild of client.guilds.cache.values()) {
    const channel = guild.channels.cache.find(c =>
      c.type === ChannelType.GuildText &&
      c.name.toLowerCase().includes(BOT_CONFIG.premiumChannelName)
    ) as TextChannel | undefined;

    if (channel) {
      premiumChannel = channel;
      break;
    }
  }

  if (premiumChannel) {
    console.log(`[Joshim] Found #${premiumChannel.name} in guild "${premiumChannel.guild.name}". Initializing Live Intel Board...`);
    pinnedIntelService.startAutoRefresh(client, premiumChannel);
  } else {
    console.warn(`[Joshim] Could not find channel containing "${BOT_CONFIG.premiumChannelName}". Will activate intel board once channel is accessed.`);
  }
});

// Handle Slash Commands and Interactive Components
client.on('interactionCreate', async (interaction) => {
  try {
    if (interaction.isChatInputCommand()) {
      if (interaction.commandName === 'joshim') {
        try {
          await handleJoshimInteraction(interaction);
        } catch (err: any) {
          console.error('[Joshim] Interaction error:', err.message);
          if (!interaction.replied && !interaction.deferred) {
            await interaction.reply({ content: 'An error occurred while communicating with the Void.', ephemeral: true }).catch(() => {});
          }
        }
      }
      return;
    }

    // Handle Quick Query Action Buttons
    if (interaction.isButton()) {
      if (interaction.customId.startsWith('quick:')) {
        const parts = interaction.customId.split(':');
        const queryType = parts[1] as QuickQueryType;
        const ownerId = parts[2];
        const targetType = parts[3] as 'riven' | 'item' | undefined;
        const targetKey = parts.slice(4).join(':');

        const owner = squadStorage.getMember(ownerId) || squadStorage.getMember(interaction.user.id);
        if (!owner) {
          return interaction.reply({
            content: '⚠️ Could not find vault records for this item. Register with `/joshim register`!',
            ephemeral: true
          }).catch(() => {});
        }

        const resolved = resolveTarget(owner, targetType, targetKey, queryType);
        if (!resolved || (!resolved.riven && !resolved.item)) {
          return interaction.reply({
            content: `⚠️ Could not find ${targetKey || 'item'} in ${owner.displayName}'s vault records.`,
            ephemeral: true
          }).catch(() => {});
        }

        // Price lookups can exceed Discord's 3s ack window
        await interaction.deferReply().catch(() => {});
        let embed: EmbedBuilder;
        if (resolved.riven) {
          embed = await quickQueriesEngine.handleRivenQuery(queryType, resolved.riven, owner.displayName);
        } else {
          embed = await quickQueriesEngine.handleItemQuery(queryType, resolved.item!, owner.displayName);
        }

        const targetId = resolved.riven
          ? `${owner.discordId}:riven:${resolved.riven.weaponName}`
          : `${owner.discordId}:item:${resolved.item!.slug || resolved.item!.name}`;
        const buttons = createQuickQueryButtons(targetId, Boolean(resolved.riven));

        return interaction.editReply({ embeds: [embed], components: buttons }).catch(() => {});
      }

      if (interaction.customId.startsWith('untrack_last:')) {
        const parts = interaction.customId.split(':');
        const ownerId = parts[1];

        if (interaction.user.id !== ownerId) {
          return interaction.reply({
            content: '⚠️ Only the user who uploaded this scan can untrack these items.',
            ephemeral: true
          }).catch(() => {});
        }

        const removed = squadStorage.untrackLastScan(ownerId);
        await interaction.update({
          content: `↩️ **Reverted last scan! Removed ${removed.length} item(s) from your vault.**`,
          components: []
        }).catch(async () => {
          if (interaction.channel && 'send' in interaction.channel) {
            await (interaction.channel as any).send(`↩️ **Reverted last scan! Removed ${removed.length} item(s) from <@${ownerId}>'s vault.**`).catch(() => {});
          }
        });
        return;
      }

      if (interaction.customId.startsWith('untrack_all:')) {
        const parts = interaction.customId.split(':');
        const ownerId = parts[1];
        const slugs = parts[2] ? parts[2].split(',') : [];

        if (interaction.user.id !== ownerId) {
          return interaction.reply({
            content: '⚠️ Only the user who uploaded this scan can untrack these items.',
            ephemeral: true
          }).catch(() => {});
        }

        const removed = slugs.length > 0
          ? squadStorage.removeItemsFromMember(ownerId, slugs)
          : squadStorage.untrackLastScan(ownerId);

        await interaction.update({
          content: `🚫 **Marked ${removed.length} item(s) as Query Only.** Removed from your tracked inventory.`,
          components: []
        }).catch(async () => {
          if (interaction.channel && 'send' in interaction.channel) {
            await (interaction.channel as any).send(`🚫 **Marked ${removed.length} item(s) as Query Only.** Removed from <@${ownerId}>'s tracked inventory.`).catch(() => {});
          }
        });
        return;
      }
    }

    // Handle Individual Item Untrack Select Menu
    if (interaction.isStringSelectMenu()) {
      if (interaction.customId.startsWith('untrack_select:')) {
        const parts = interaction.customId.split(':');
        const ownerId = parts[1];

        if (interaction.user.id !== ownerId) {
          return interaction.reply({
            content: '⚠️ Only the user who uploaded this scan can untrack these items.',
            ephemeral: true
          }).catch(() => {});
        }

        const selectedSlugs = interaction.values;
        squadStorage.removeItemsFromMember(ownerId, selectedSlugs);

        return interaction.reply({
          content: `🗑️ **Untracked ${selectedSlugs.length} item(s) from your vault!** Your inventory portfolio has been recalculated.`,
          ephemeral: true
        }).catch(() => {});
      }
    }
  } catch (err: any) {
    console.error('[Joshim] Global interaction error:', err.message);
  }
});

async function handleMessageQuickQuery(message: Message, query: ParsedQuickQuery) {
  const member = squadStorage.getMember(message.author.id);
  let targetOwner: SquadMember | undefined = member;
  let targetType: 'riven' | 'item' | undefined;
  let targetKey: string | undefined = query.target;

  // 1. If this message is a Discord reply, inspect referenced message
  if (message.reference && message.reference.messageId) {
    try {
      const referencedMsg = await message.channel.messages.fetch(message.reference.messageId);
      if (referencedMsg) {
        // Check if referenced message has quick action buttons with target metadata
        for (const row of referencedMsg.components) {
          if ('components' in row) {
            for (const comp of row.components) {
              if ('customId' in comp && typeof comp.customId === 'string' && comp.customId.startsWith('quick:')) {
                const parts = comp.customId.split(':');
                const ownerId = parts[2];
                targetType = parts[3] as 'riven' | 'item';
                if (!targetKey) {
                  targetKey = parts.slice(4).join(':');
                }
                const foundOwner = squadStorage.getMember(ownerId);
                if (foundOwner) targetOwner = foundOwner;
                break;
              }
            }
          }
          if (targetType) break;
        }

        // Check if referenced message has embeds with riven/item titles
        if (!targetKey && referencedMsg.embeds.length > 0) {
          const embed = referencedMsg.embeds[0];
          const title = embed.title || '';
          if (title.toLowerCase().includes('riven:')) {
            targetType = 'riven';
            const match = title.match(/riven:\s*([a-z0-9-]+)/i);
            if (match) targetKey = match[1];
          } else if (title.toLowerCase().includes('price valuation:') || title.toLowerCase().includes('weapon intel:')) {
            const match = title.match(/:\s*([a-z0-9-]+)/i);
            if (match) targetKey = match[1];
          }
        }

        // Check if referenced message was an image upload by a user
        if (!targetOwner && referencedMsg.author && !referencedMsg.author.bot) {
          targetOwner = squadStorage.getMember(referencedMsg.author.id);
        }
      }
    } catch (refErr) {
      console.warn('[Joshim QuickQuery] Could not fetch referenced message:', refErr);
    }
  }

  // 2. If inside a thread, check if the thread belongs to a registered member
  if (!targetOwner && message.channel.isThread()) {
    const allMembers = squadStorage.getAllMembers();
    targetOwner = allMembers.find(m => m.threadId === message.channel.id) || member;
  }

  if (!targetOwner) {
    await message.reply('⚠️ *Could not locate your Bishumaik Vault registration. Run `/joshim register` to initialize your vault!*').catch(() => {});
    return;
  }

  const resolved = resolveTarget(targetOwner, targetType, targetKey, query.type);
  if (!resolved || (!resolved.riven && !resolved.item)) {
    await message.reply(
      `⚠️ *Could not identify which item you are asking about.* ` +
      `Try replying directly to the image or item card, or specify the name (e.g. \`${query.type.toLowerCase()} dokrahm\`).`
    ).catch(() => {});
    return;
  }

  let embed: EmbedBuilder;
  if (resolved.riven) {
    embed = await quickQueriesEngine.handleRivenQuery(query.type, resolved.riven, targetOwner.displayName);
  } else {
    embed = await quickQueriesEngine.handleItemQuery(query.type, resolved.item!, targetOwner.displayName);
  }

  const targetId = resolved.riven
    ? `${targetOwner.discordId}:riven:${resolved.riven.weaponName}`
    : `${targetOwner.discordId}:item:${resolved.item!.slug || resolved.item!.name}`;
  const buttons = createQuickQueryButtons(targetId, Boolean(resolved.riven));

  await message.reply({ embeds: [embed], components: buttons }).catch(() => {});
}

// Handle Direct Screenshot drops & Quick Query Replies in Discord
client.on('messageCreate', async (message: Message) => {
  if (message.author.bot) return;

  const channel = message.channel;
  console.log(`[Joshim Msg] Received message from ${message.author.username} in channel ${channel.id} (type ${channel.type}). Attachments: ${message.attachments.size}`);

  const member = squadStorage.getMember(message.author.id);
  const isMemberThread = member && member.threadId === channel.id;
  const isReply = Boolean(message.reference?.messageId);

  const isPremiumOrThread =
    isMemberThread ||
    isReply ||
    (channel.type === ChannelType.GuildText && channel.name.toLowerCase().includes(BOT_CONFIG.premiumChannelName)) ||
    (channel.isThread() && (channel.parent?.name.toLowerCase().includes(BOT_CONFIG.premiumChannelName) || channel.name.includes('Vault')));

  if (!isPremiumOrThread) {
    console.log('[Joshim Msg] Message was not in a premium channel, vault thread, or reply.');
    return;
  }

  const imageAttachments = message.attachments.filter(a =>
    a.contentType?.startsWith('image/') ||
    /\.(png|jpg|jpeg|webp)$/i.test(a.name || '')
  );

  console.log(`[Joshim Msg] Detected ${imageAttachments.size} image attachment(s).`);

  if (imageAttachments.size === 0) {
    // "sold hydroid prime systems 25p" / "bought … 30p" logs a trade for group stats
    const tradeLine = parseTradeMessage(message.content);
    if (tradeLine && member) {
      const name = catalog.findFuzzy(tradeLine.name, 0.75)?.item.name ?? tradeLine.name;
      const trade: TradeRecord = {
        id: `discord_${message.id}`,
        at: new Date(message.createdTimestamp).toISOString(),
        kind: tradeLine.kind,
        partner: tradeLine.partner,
        plat: tradeLine.kind === 'SELL' ? tradeLine.plat : -tradeLine.plat,
        items: [{ name, quantity: tradeLine.quantity, plat: tradeLine.plat }],
        source: 'discord'
      };
      squadStorage.addTrade(member.discordId, trade);
      const total = (squadStorage.getMember(member.discordId)?.trades || [])
        .reduce((n, t) => n + t.plat, 0);
      await message.reply(
        `📒 Logged: **${tradeLine.kind === 'SELL' ? 'sold' : 'bought'} ${tradeLine.quantity > 1 ? `${tradeLine.quantity}× ` : ''}${name}** for **${tradeLine.plat}p**. Your net trading: **${total >= 0 ? '+' : ''}${total}p**.`
      ).catch(() => {});
      return;
    }

    // Check if the user is replying or asking with a quick query
    const quickQuery = parseQuickQuery(message.content);
    if (quickQuery) {
      console.log(`[Joshim QuickQuery] Text query triggered by ${message.author.username}: ${quickQuery.type} (target: ${quickQuery.target || 'auto'})`);
      await handleMessageQuickQuery(message, quickQuery);
      return;
    }

    if (message.attachments.size === 0) {
      console.warn('[Joshim Msg] Notice: 0 attachments received and not a quick query.');
    }
    return;
  }

  // Process all image attachments in the message (single or batch)
  const tempDir = path.join(process.cwd(), 'data', 'temp_scans');
  if (!fs.existsSync(tempDir)) fs.mkdirSync(tempDir, { recursive: true });

  const totalImages = imageAttachments.size;
  const statusMsg = await message.reply(
    `🔍 *Joshim is channeling the Void to inspect ${totalImages} screenshot(s)...*`
  );

  const allDetectedItems: InventoryItem[] = [];
  const allDetectedRivens: any[] = [];
  let isRelicLayout = false;

  try {
    let index = 0;
    for (const att of imageAttachments.values()) {
      index++;
      const tempFile = path.join(tempDir, `scan_${Date.now()}_${index}_${att.name}`);

      try {
        const res = await fetch(att.url);
        const buffer = Buffer.from(await res.arrayBuffer());
        fs.writeFileSync(tempFile, buffer);

        const parseResult = await parseScreenshot(tempFile, { persist: false });
        // The member's own desktop app re-reads it and merges it into their vault.
        if (member?.desktopLinked && parseResult.items.length) {
          try {
            queueForDesktop(message.author.id, tempFile, message.createdAt, att.name);
          } catch (e) {
            console.warn('[Joshim Desktop Inbox] Failed queueing screenshot:', e);
          }
        }

        if (parseResult.riven) {
          allDetectedRivens.push(parseResult.riven);
        }
        if (parseResult.items && parseResult.items.length > 0) {
          allDetectedItems.push(...parseResult.items);
        }
        if (parseResult.layoutType === 'RELIC_REWARD') {
          isRelicLayout = true;
        }
      } catch (attErr) {
        console.error(`[Joshim OCR] Error processing image ${index}:`, attErr);
      } finally {
        try {
          if (fs.existsSync(tempFile)) fs.unlinkSync(tempFile);
        } catch {}
      }
    }

    // 1. Send Riven Price & Quality Evaluation directly into the private vault thread / current channel
    if (allDetectedRivens.length > 0) {
      for (const riven of allDetectedRivens) {
        // ALWAYS post full price & quality breakdown directly in the private vault thread / upload channel
        await rivenEngine.announceRiven(
          message.channel,
          message.author.displayName || message.author.username,
          message.author.id,
          riven,
          true // isPrivateVault
        );

        // If uploaded in a private thread and it's a high-tier / god-roll riven, cross-post announcement to public #warframe-premium
        if (message.channel.isThread()) {
          const parentChannel = message.channel.parent as TextChannel | null;
          const isHighTier =
            riven.rollGrade === 'S+' ||
            riven.rollGrade === 'S' ||
            riven.rollGrade === 'A' ||
            (riven.score !== undefined && riven.score >= 80);
          if (parentChannel && isHighTier) {
            await rivenEngine.announceRiven(
              parentChannel,
              message.author.displayName || message.author.username,
              message.author.id,
              riven,
              false // public announcement
            );
          }
        }
      }
    }

    // 2. Aggregate & Deduplicate all detected items
    const aggregatedMap = new Map<string, InventoryItem>();
    for (const item of allDetectedItems) {
      const key = item.slug || item.name;
      if (aggregatedMap.has(key)) {
        const existing = aggregatedMap.get(key)!;
        existing.quantity = (existing.quantity || 1) + (item.quantity || 1);
        if (!existing.platPrice && item.platPrice) existing.platPrice = item.platPrice;
        if (!existing.ducatValue && item.ducatValue) existing.ducatValue = item.ducatValue;
      } else {
        aggregatedMap.set(key, { ...item, quantity: item.quantity || 1 });
      }
    }
    const finalItems = Array.from(aggregatedMap.values());

    // The parser prices from the offline cache only, which the bot never fills: fetch live prices
    await Promise.all(finalItems.filter(i => i.category !== 'Riven' && i.isTradeable).map(async i => {
      const orders = await marketClient.getItemOrders(i.slug, false, marketRank(i.name, i.rank)).catch(() => null);
      if (orders?.lowestSellPrice) i.platPrice = orders.lowestSellPrice;
    }));

    // Update member inventory if registered
    squadStorage.updateMemberInventory(
      message.author.id,
      finalItems,
      allDetectedRivens.length > 0 ? allDetectedRivens : undefined
    );

    // 3. Render Output
    if (finalItems.length === 0 && allDetectedRivens.length === 0) {
      await statusMsg.edit('⚠️ *No recognizable Warframe items or text detected in the uploaded screenshot(s).*');
      return;
    }

    // If only Rivens were uploaded, delete the temporary processing status message (Riven Card was already sent above)
    if (finalItems.length === allDetectedRivens.length && finalItems.every(i => i.category === 'Riven')) {
      await statusMsg.delete().catch(() => {});
      const captionQuery = parseQuickQuery(message.content);
      if (captionQuery) {
        console.log(`[Joshim QuickQuery] Caption query accompanying riven image: ${captionQuery.type}`);
        await handleMessageQuickQuery(message, captionQuery);
      }
      return;
    }

    // Filter out Rivens from general inventory grid embed if other items are present
    const nonRivenItems = finalItems.filter(i => i.category !== 'Riven');
    const itemsToRender = nonRivenItems.length > 0 ? nonRivenItems : finalItems;

    // Single Fissure Crack Round (only if exactly 1 item from 1 relic screenshot)
    if (totalImages === 1 && finalItems.length === 1 && isRelicLayout) {
      const bestItem = finalItems[0];
      const { round, isNew } = squadFissureEngine.recordRelicDrop(
        message.channel.id,
        message.author.id,
        message.author.displayName || message.author.username,
        bestItem
      );

      const roundEmbed = squadFissureEngine.createRoundEmbed(round);
      const untrackSingleBtn = new ButtonBuilder()
        .setCustomId(`untrack_all:${message.author.id}`)
        .setLabel('❌ Query Only (Untrack)')
        .setStyle(ButtonStyle.Secondary);
      const singleRow = new ActionRowBuilder<ButtonBuilder>().addComponents(untrackSingleBtn);

      if (isNew || !round.messageId) {
        const sent = await message.channel.send({ embeds: [roundEmbed], components: [singleRow] });
        round.messageId = sent.id;
        await statusMsg.delete().catch(() => {});
      } else {
        try {
          const existing = await message.channel.messages.fetch(round.messageId);
          await existing.edit({ embeds: [roundEmbed], components: [singleRow] });
          await statusMsg.delete().catch(() => {});
        } catch {
          await message.channel.send({ embeds: [roundEmbed], components: [singleRow] });
        }
      }
      return;
    }

    // Multi-Item / Batch Inventory & Foundry Ingestion
    if (itemsToRender.length > 0) {
      let totalPlat = 0;
      let totalDucats = 0;

      itemsToRender.forEach(i => {
        const sellPlat = i.platPrice || (i.ducatValue === 100 ? 25 : i.ducatValue === 45 ? 6 : 2);
        totalPlat += sellPlat * (i.quantity || 1);
        totalDucats += (i.ducatValue || 0) * (i.quantity || 1);
      });

      const gridEmbed = new EmbedBuilder()
        .setTitle(`📦 Ingested ${itemsToRender.length} Unique Items from ${totalImages} Screenshot(s)`)
        .setColor(BOT_CONFIG.colors.voidTeal)
        .setDescription(
          `Vault Owner: **${message.author.displayName || message.author.username}**\n` +
          `💎 **Est. Total Value:** ~${totalPlat} Plat | 🪙 **Total Ducats:** ${totalDucats}\n` +
          `*Click any command box below to copy trade-chat text directly!*`
        );

      // Separate line fields with Short ID, direct Market link, and 1-click copy WTS & WTB
      itemsToRender.slice(0, 16).forEach((i, idx) => {
        const shortId = idx + 1;
        const sellPlat = i.platPrice || (i.ducatValue === 100 ? 25 : i.ducatValue === 45 ? 6 : 2);
        const marketSlug = i.slug || i.name.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        const marketUrl = `https://warframe.market/items/${marketSlug}`;

        gridEmbed.addFields({
          name: `🔹 [#${shortId}] ${i.name} (x${i.quantity || 1}) — ~${sellPlat}p | ${i.ducatValue || 0}D`,
          value: `🔗 [warframe.market ↗](${marketUrl}) • Untrack: \`/joshim untrack target: ${shortId}\`\nSell: \`WTS [${i.name}] ${sellPlat}p\``,
          inline: false
        });
      });

      if (itemsToRender.length > 16) {
        gridEmbed.addFields({
          name: '➕ More Items',
          value: `*...and ${itemsToRender.length - 16} additional items logged to your Bishumaik Ledger.*`,
          inline: false
        });
      }

      // WTB only the parts still missing from sets this scan touched, judged against the whole vault
      const scannedSets = new Set(itemsToRender.map(i => catalog.findExact(i.name)?.setName).filter(Boolean));
      const owned = squadStorage.getMember(message.author.id)?.inventory ?? itemsToRender;
      const incompleteSets = catalog.evaluatePrimeSets(owned)
        .filter(s => scannedSets.has(s.name) && !s.isComplete)
        .slice(0, 5);
      for (const set of incompleteSets) {
        const missing = set.components.filter(c => c.owned < c.quantityNeeded);
        const lines = await Promise.all(missing.map(async c => {
          const orders = await marketClient.getItemOrders(c.slug).catch(() => null);
          const price = orders?.lowestSellPrice ? ` ${orders.lowestSellPrice}p` : '';
          const count = c.quantityNeeded - c.owned > 1 ? ` x${c.quantityNeeded - c.owned}` : '';
          // Warframe parts trade as "… Chassis Blueprint"
          const name = toMarketSlug(c.slug).endsWith('_blueprint') && !c.name.endsWith('Blueprint') ? `${c.name} Blueprint` : c.name;
          return `Buy: \`WTB [${name}]${count}${price}\``;
        }));
        gridEmbed.addFields({ name: `🧩 Missing from ${set.name} Set`, value: lines.join('\n').slice(0, 1024), inline: false });
      }

      // Check for any trade matches with squad
      const tradeMatches = squadTradeMatcher.findSquadTradeOpportunities();
      if (tradeMatches.length > 0) {
        const userMatches = tradeMatches.filter(
          t => t.fromUserId === message.author.id || t.toUserId === message.author.id
        );
        if (userMatches.length > 0) {
          gridEmbed.addFields({
            name: '🤝 Active Squad Trade Synergies',
            value: userMatches.slice(0, 4).map(u => `• ${u.reason}`).join('\n'),
            inline: false
          });
        }
      }

      gridEmbed.setFooter({ text: "Joshim • Click code box to copy • /joshim untrack target: last to undo", iconURL: BOT_CONFIG.avatarUrl });
      gridEmbed.setTimestamp();

      // Interactive Untrack Controls
      const components: any[] = [];
      const itemSlugsJoined = itemsToRender.map(i => i.slug || i.name).slice(0, 10).join(',');

      // 1. Untrack Last Button & Untrack All Button
      const untrackLastBtn = new ButtonBuilder()
        .setCustomId(`untrack_last:${message.author.id}`)
        .setLabel('↩️ Untrack Last Scan')
        .setStyle(ButtonStyle.Danger);

      const untrackAllBtn = new ButtonBuilder()
        .setCustomId(`untrack_all:${message.author.id}`)
        .setLabel('❌ Query Only (Untrack All)')
        .setStyle(ButtonStyle.Secondary);

      const btnRow = new ActionRowBuilder<ButtonBuilder>().addComponents(untrackLastBtn, untrackAllBtn);
      components.push(btnRow);

      if (itemsToRender.length > 1) {
        const selectOptions = itemsToRender.slice(0, 25).map((i, idx) => ({
          label: `[#${idx + 1}] ${i.name}`.slice(0, 100),
          value: (idx + 1).toString(),
          description: `Remove #${idx + 1} (${i.name}) from tracked vault`.slice(0, 100)
        }));

        const selectMenu = new StringSelectMenuBuilder()
          .setCustomId(`untrack_select:${message.author.id}`)
          .setPlaceholder('🗑️ Untrack a specific item by Short ID...')
          .addOptions(selectOptions);

        const selectRow = new ActionRowBuilder<StringSelectMenuBuilder>().addComponents(selectMenu);
        components.push(selectRow);
      }

      // Add Quick Query action buttons for the primary item in this scan
      if (itemsToRender.length > 0) {
        const topItem = itemsToRender[0];
        const targetId = `${message.author.id}:item:${topItem.slug || topItem.name}`;
        const quickButtons = createQuickQueryButtons(targetId, false);
        components.push(...quickButtons);
      }

      await statusMsg.delete().catch(() => {});
      await message.channel.send({ embeds: [gridEmbed], components });

      // Check if user accompanied the screenshot upload with a quick query caption
      const captionQuery = parseQuickQuery(message.content);
      if (captionQuery) {
        console.log(`[Joshim QuickQuery] Caption query accompanying image upload: ${captionQuery.type}`);
        await handleMessageQuickQuery(message, captionQuery);
      }
    }
  } catch (err: any) {
    console.error('[Joshim Batch OCR Error]', err);
    await statusMsg.edit(`❌ *Error reading screenshots: ${err.message}*`);
  }
});

// Lightweight Local HTTP Bridge for Desktop Companion App
const HTTP_PORT = 4040;
const httpServer = http.createServer(async (req, res) => {
  res.setHeader('Content-Type', 'application/json');

  if (req.method === 'POST' && req.url === '/api/relay-scan') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', async () => {
      try {
        const payload = JSON.parse(body);
        const { username, result } = payload;
        const member = squadStorage.getMemberByUsername(username);

        if (!member) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: `Member ${username} not registered. Run /joshim register first!` }));
          return;
        }

        squadStorage.updateMemberInventory(member.discordId, result.items, result.riven ? [result.riven] : undefined);

        // If member has a thread, forward scan summary to their thread
        if (member.threadId) {
          try {
            const thread = await client.channels.fetch(member.threadId) as any;
            if (thread && thread.send) {
              if (result.riven) {
                await rivenEngine.announceRiven(
                  thread.parent as TextChannel || thread,
                  member.displayName,
                  member.discordId,
                  result.riven
                );
              } else if (result.items && result.items.length > 0) {
                const bestItem = result.items[0];
                const { round } = squadFissureEngine.recordRelicDrop(
                  member.threadId,
                  member.discordId,
                  member.displayName,
                  bestItem
                );
                const embed = squadFissureEngine.createRoundEmbed(round);
                await thread.send({ embeds: [embed] });
              }
            }
          } catch (e) {
            console.warn('[Joshim HTTP Relay] Failed sending to thread:', e);
          }
        }

        res.writeHead(200);
        res.end(JSON.stringify({ success: true, member: member.displayName }));
      } catch (err: any) {
        res.writeHead(500);
        res.end(JSON.stringify({ error: err.message }));
      }
    });
  } else if (req.method === 'POST' && req.url === '/api/relay-trade') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const { username, trade } = JSON.parse(body) as { username: string; trade: TradeRecord };
        const member = squadStorage.getMemberByUsername(username);
        if (!member) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: `Member ${username} not registered.` }));
          return;
        }
        const added = squadStorage.addTrade(member.discordId, trade);
        res.writeHead(200);
        res.end(JSON.stringify({ success: true, added, member: member.displayName }));
      } catch (err: any) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: err.message }));
      }
    });
  } else if (req.method === 'GET' && req.url?.startsWith('/api/desktop-inbox')) {
    // The desktop app asks for its owner's Discord screenshots (and links the member on first ask).
    const username = new URL(req.url, 'http://127.0.0.1').searchParams.get('username') || '';
    const member = squadStorage.getMemberByUsername(username);
    if (!member) {
      res.writeHead(404);
      res.end(JSON.stringify({ error: `Member ${username} not registered.` }));
      return;
    }
    squadStorage.linkDesktop(member.discordId);
    res.writeHead(200);
    res.end(JSON.stringify({ member: member.displayName, files: listInbox(member.discordId) }));
  } else if (req.method === 'POST' && req.url === '/api/desktop-inbox/ack') {
    let body = '';
    req.on('data', chunk => { body += chunk; });
    req.on('end', () => {
      try {
        const { username, files } = JSON.parse(body) as { username: string; files: string[] };
        const member = squadStorage.getMemberByUsername(username);
        if (!member) {
          res.writeHead(404);
          res.end(JSON.stringify({ error: `Member ${username} not registered.` }));
          return;
        }
        res.writeHead(200);
        res.end(JSON.stringify({ removed: ackInbox(member.discordId, files || []) }));
      } catch (err: any) {
        res.writeHead(400);
        res.end(JSON.stringify({ error: err.message }));
      }
    });
  } else if (req.method === 'GET' && req.url === '/api/squad-trades') {
    const members = squadStorage.getAllMembers().map(m => ({ member: m.displayName, trades: m.trades || [] }));
    res.writeHead(200);
    res.end(JSON.stringify({ members }));
  } else {
    res.writeHead(404);
    res.end(JSON.stringify({ error: 'Endpoint not found' }));
  }
});

httpServer.on('error', (err: any) => {
  if (err.code === 'EADDRINUSE') {
    console.warn(`[Joshim Relay Bridge] Port ${HTTP_PORT} already in use, running without local HTTP listener.`);
  } else {
    console.error('[Joshim Relay Bridge] Server error:', err);
  }
});

// Loopback only: the relay bridge is for the desktop app on this machine.
httpServer.listen(HTTP_PORT, '127.0.0.1', () => {
  console.log(`[Joshim Relay Bridge] Listening on http://127.0.0.1:${HTTP_PORT}/api/relay-scan`);
});

// Start Discord client
client.login(BOT_CONFIG.token).catch(err => {
  console.error('[Joshim Login Error] Failed to log in with token:', err);
});
