import {
  LayoutDashboard,
  Package,
  Coins,
  Gem,
  PackageCheck,
  Sparkles,
  Crosshair,
  Settings,
  Compass,
  ArrowLeftRight,
  BookText,
  Brain,
  MessageSquareText,
  Hammer,
  type LucideIcon
} from 'lucide-react';
import type { TabId } from '../store/useStore';

export interface NavEntry {
  id: TabId;
  label: string;
  hint: string;
  icon: LucideIcon;
  group: 'Trade' | 'Collection' | 'Tools' | 'System';
  shortcut: string;
}

export const NAV: NavEntry[] = [
  { id: 'dashboard', label: 'Overview', hint: 'Totals, alerts and screenshot import', icon: LayoutDashboard, group: 'Trade', shortcut: '1' },
  { id: 'advisor', label: 'Vault Advisor', hint: 'Your whole account from AlecaFrame, read and ranked', icon: Brain, group: 'Trade', shortcut: '2' },
  { id: 'trades', label: 'Trades', hint: 'Your trade history, gains, squad board and what to farm', icon: ArrowLeftRight, group: 'Trade', shortcut: '3' },
  { id: 'platinum-sales', label: 'Platinum Sales', hint: 'Complete sets and spare parts to sell', icon: Coins, group: 'Trade', shortcut: '4' },
  { id: 'baro-kiosk', label: 'Baro Kiosk', hint: 'Duplicates that are safe to melt for ducats', icon: Gem, group: 'Trade', shortcut: '5' },
  { id: 'explore', label: 'Explore', hint: 'Browse every item with pictures, filters and quick trade', icon: Compass, group: 'Collection', shortcut: '6' },
  { id: 'inventory', label: 'Inventory', hint: 'Everything parsed from your screenshots', icon: Package, group: 'Collection', shortcut: '7' },
  { id: 'history', label: 'Sync History', hint: 'Every screenshot sync, by source — undo any of them', icon: BookText, group: 'Collection', shortcut: 'H' },
  { id: 'planner', label: 'Foundry Planner', hint: 'Recipes, foundry queue, mastery and where to farm each part', icon: Hammer, group: 'Collection', shortcut: 'P' },
  { id: 'mastery-vault', label: 'Mastery & Relics', hint: 'Protected copies and relic matches', icon: PackageCheck, group: 'Collection', shortcut: '8' },
  { id: 'riven-workshop', label: 'Riven Workshop', hint: 'Grade a riven and decide keep, sell or reroll', icon: Sparkles, group: 'Tools', shortcut: '9' },
  { id: 'arsenal-build', label: 'Arsenal Builds', hint: 'Loadouts from the mods you own', icon: Crosshair, group: 'Tools', shortcut: '0' },
  { id: 'chat', label: 'AI Chat', hint: 'Ask Claude, Cursor or Antigravity about your vault, trades and prices', icon: MessageSquareText, group: 'Tools', shortcut: 'J' },
  { id: 'settings', label: 'Settings', hint: 'Folders, sync schedule and local system', icon: Settings, group: 'System', shortcut: ',' }
];
