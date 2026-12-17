import fs from 'fs';
import path from 'path';
import type { SquadMember } from './types';
import type { InventoryItem, RivenEvaluation } from '../shared/types';
import type { TradeRecord } from '../shared/trades';

const DATA_DIR = path.join(process.cwd(), 'data');
const DB_FILE = path.join(DATA_DIR, 'squad_database.json');

export interface SquadDatabase {
  members: Record<string, SquadMember>; // keyed by discordId
  usernameMap: Record<string, string>; // lowercase username -> discordId
  pinnedIntelMessageId?: string;
  pinnedIntelChannelId?: string;
}

class SquadStorageService {
  private db: SquadDatabase = {
    members: {},
    usernameMap: {}
  };

  constructor() {
    this.load();
  }

  private load() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      if (fs.existsSync(DB_FILE)) {
        const raw = fs.readFileSync(DB_FILE, 'utf-8');
        this.db = JSON.parse(raw);
        console.log(`[Joshim Storage] Loaded ${Object.keys(this.db.members).length} squad members.`);
      }
    } catch (err) {
      console.warn('[Joshim Storage] Failed loading database, starting clean:', err);
      this.db = { members: {}, usernameMap: {} };
    }
  }

  public reload() {
    this.load();
  }

  public save() {
    try {
      if (!fs.existsSync(DATA_DIR)) {
        fs.mkdirSync(DATA_DIR, { recursive: true });
      }
      fs.writeFileSync(DB_FILE, JSON.stringify(this.db, null, 2), 'utf-8');
    } catch (err) {
      console.error('[Joshim Storage] Error saving database:', err);
    }
  }

  public getMember(discordId: string): SquadMember | undefined {
    return this.db.members[discordId];
  }

  public getMemberByUsername(username: string): SquadMember | undefined {
    const id = this.db.usernameMap[username.toLowerCase()];
    return id ? this.db.members[id] : undefined;
  }

  public linkDesktop(discordId: string) {
    const member = this.db.members[discordId];
    if (!member || member.desktopLinked) return;
    member.desktopLinked = true;
    this.save();
  }

  public getAllMembers(): SquadMember[] {
    return Object.values(this.db.members);
  }

  public registerMember(discordId: string, username: string, displayName: string, threadId: string): SquadMember {
    const existing = this.db.members[discordId];
    if (existing) {
      existing.threadId = threadId;
      existing.username = username;
      existing.displayName = displayName;
      existing.lastActive = new Date().toISOString();
      this.db.usernameMap[username.toLowerCase()] = discordId;
      this.save();
      return existing;
    }

    const newMember: SquadMember = {
      discordId,
      username,
      displayName,
      threadId,
      registeredAt: new Date().toISOString(),
      lastActive: new Date().toISOString(),
      inventory: [],
      rivens: [],
      portfolioHistory: [],
      favoriteWeapons: []
    };

    this.db.members[discordId] = newMember;
    this.db.usernameMap[username.toLowerCase()] = discordId;
    this.save();
    return newMember;
  }

  public updateMemberInventory(discordId: string, items: InventoryItem[], rivens?: RivenEvaluation[]) {
    const member = this.db.members[discordId];
    if (!member) return;

    // Merge or replace inventory
    const existingMap = new Map(member.inventory.map(i => [i.slug || i.name, i]));
    for (const newItem of items) {
      const key = newItem.slug || newItem.name;
      existingMap.set(key, newItem);
    }
    member.inventory = Array.from(existingMap.values());

    if (rivens && rivens.length > 0) {
      const rivenMap = new Map(member.rivens.map(r => [r.id || r.weaponName, r]));
      for (const r of rivens) {
        rivenMap.set(r.id || r.weaponName, r);
      }
      member.rivens = Array.from(rivenMap.values());
    }

    // Calculate current portfolio snapshot
    let totalPlat = 0;
    let totalDucats = 0;
    for (const item of member.inventory) {
      const plat = item.platPrice || 0;
      const ducat = item.ducatValue || 0;
      totalPlat += plat * (item.quantity || 1);
      totalDucats += ducat * (item.quantity || 1);
    }

    member.portfolioHistory.push({
      timestamp: new Date().toISOString(),
      totalPlat,
      totalDucats
    });

    // Keep up to 50 historical snapshots
    if (member.portfolioHistory.length > 50) {
      member.portfolioHistory.shift();
    }

    // Record last scan slugs for easy 'untrack last'
    member.lastScanSlugs = items.map(i => (i.slug || i.name).toLowerCase().trim());

    // Re-index all inventory items with sequential shortIds (1, 2, 3...)
    member.inventory.forEach((item, index) => {
      item.shortId = (index + 1).toString();
    });

    member.lastActive = new Date().toISOString();
    this.save();
  }

  public untrackLastScan(discordId: string): InventoryItem[] {
    const member = this.db.members[discordId];
    if (!member || !member.lastScanSlugs || member.lastScanSlugs.length === 0) {
      return [];
    }

    const removeSet = new Set(member.lastScanSlugs);
    const removedItems = member.inventory.filter(i => {
      const slug = (i.slug || '').toLowerCase().trim();
      const name = (i.name || '').toLowerCase().trim();
      return removeSet.has(slug) || removeSet.has(name);
    });

    member.inventory = member.inventory.filter(i => {
      const slug = (i.slug || '').toLowerCase().trim();
      const name = (i.name || '').toLowerCase().trim();
      return !removeSet.has(slug) && !removeSet.has(name);
    });

    member.lastScanSlugs = [];

    // Re-index remaining items
    member.inventory.forEach((item, index) => {
      item.shortId = (index + 1).toString();
    });

    // Recalculate portfolio
    let totalPlat = 0;
    let totalDucats = 0;
    for (const item of member.inventory) {
      const plat = item.platPrice || 0;
      const ducat = item.ducatValue || 0;
      totalPlat += plat * (item.quantity || 1);
      totalDucats += ducat * (item.quantity || 1);
    }

    if (member.portfolioHistory.length > 0) {
      member.portfolioHistory[member.portfolioHistory.length - 1] = {
        timestamp: new Date().toISOString(),
        totalPlat,
        totalDucats
      };
    }

    this.save();
    console.log(`[Joshim Storage] Untracked last scan (${removedItems.length} items) for ${member.displayName}`);
    return removedItems;
  }

  public removeItemsFromMember(discordId: string, itemQueries: string[]): InventoryItem[] {
    const member = this.db.members[discordId];
    if (!member) return [];

    const querySet = new Set(itemQueries.map(s => s.toLowerCase().trim().replace(/^#/, '')));

    const removedItems = member.inventory.filter(i => {
      const shortId = (i.shortId || '').toLowerCase().trim();
      const slug = (i.slug || '').toLowerCase().trim();
      const name = (i.name || '').toLowerCase().trim();
      return querySet.has(shortId) || querySet.has(slug) || querySet.has(name);
    });

    member.inventory = member.inventory.filter(i => {
      const shortId = (i.shortId || '').toLowerCase().trim();
      const slug = (i.slug || '').toLowerCase().trim();
      const name = (i.name || '').toLowerCase().trim();
      return !querySet.has(shortId) && !querySet.has(slug) && !querySet.has(name);
    });

    // Re-index remaining items
    member.inventory.forEach((item, index) => {
      item.shortId = (index + 1).toString();
    });

    let totalPlat = 0;
    let totalDucats = 0;
    for (const item of member.inventory) {
      const plat = item.platPrice || 0;
      const ducat = item.ducatValue || 0;
      totalPlat += plat * (item.quantity || 1);
      totalDucats += ducat * (item.quantity || 1);
    }

    if (member.portfolioHistory.length > 0) {
      member.portfolioHistory[member.portfolioHistory.length - 1] = {
        timestamp: new Date().toISOString(),
        totalPlat,
        totalDucats
      };
    }

    member.lastActive = new Date().toISOString();
    this.save();
    console.log(`[Joshim Storage] Untracked ${removedItems.length} items for ${member.displayName}`);
    return removedItems;
  }

  /** Store a member's trade; returns false if it was already recorded. */
  public addTrade(discordId: string, trade: TradeRecord): boolean {
    const member = this.db.members[discordId];
    if (!member) return false;
    member.trades = member.trades || [];
    if (member.trades.some(t => t.id === trade.id || (trade.sourceKey && t.sourceKey === trade.sourceKey))) return false;
    member.trades.push({ ...trade, member: member.displayName });
    member.lastActive = new Date().toISOString();
    this.save();
    return true;
  }

  public getPinnedIntel(): { messageId?: string; channelId?: string } {
    return {
      messageId: this.db.pinnedIntelMessageId,
      channelId: this.db.pinnedIntelChannelId
    };
  }

  public setPinnedIntel(messageId: string, channelId: string) {
    this.db.pinnedIntelMessageId = messageId;
    this.db.pinnedIntelChannelId = channelId;
    this.save();
  }
}

export const squadStorage = new SquadStorageService();
