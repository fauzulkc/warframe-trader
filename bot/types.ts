import type { InventoryItem, RivenEvaluation } from '../shared/types';
import type { TradeRecord } from '../shared/trades';

export interface SquadMember {
  discordId: string;
  username: string;
  displayName: string;
  threadId?: string;
  registeredAt: string;
  lastActive: string;
  inventory: InventoryItem[];
  rivens: RivenEvaluation[];
  portfolioHistory: {
    timestamp: string;
    totalPlat: number;
    totalDucats: number;
  }[];
  favoriteWeapons: string[];
  /** Completed trades relayed from the desktop app or logged in Discord. */
  trades?: TradeRecord[];
  /** Set once this member's desktop app checks in; their Discord screenshots then sync to it. */
  desktopLinked?: boolean;
  lastScanSlugs?: string[];
}

export interface FissureDrop {
  memberId: string;
  memberName: string;
  itemName: string;
  slug: string;
  rarity: 'Common' | 'Uncommon' | 'Rare';
  ducats: number;
  platPrice: number;
  isVaulted: boolean;
  score: number; // calculated pick priority
}

export interface SquadFissureRound {
  id: string;
  channelId: string;
  startedAt: number;
  drops: FissureDrop[];
  messageId?: string;
}

export interface TradeMatchRecommendation {
  fromUser: string;
  fromUserId: string;
  toUser: string;
  toUserId: string;
  itemName: string;
  slug: string;
  ducatValue: number;
  platValue: number;
  reason: string;
  targetSet: string;
}

export interface RivenMatchRecommendation {
  ownerName: string;
  ownerId: string;
  interestedName: string;
  interestedId: string;
  weaponName: string;
  rivenTitle: string;
  grade: string;
  estimatedPlat: number;
}
