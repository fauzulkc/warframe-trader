import React from 'react';
import { HardDrive, WifiOff } from 'lucide-react';
import { useStore } from '../store/useStore';
import { LotusIcon } from './WarframeIcons';
import { NAV, type NavEntry } from './nav';

const GROUPS: NavEntry['group'][] = ['Trade', 'Collection', 'Tools', 'System'];

export const Sidebar: React.FC = () => {
  const { activeTab, setActiveTab, chatPanel, toggleChat, aleca, inventory, completeSets, looseSales, baroKiosk, relicSynergies, systemStatus } = useStore();

  const badges: Partial<Record<NavEntry['id'], string | undefined>> = {
    'platinum-sales': completeSets.length + looseSales.length ? String(completeSets.length + looseSales.length) : undefined,
    'baro-kiosk': baroKiosk.totalGuaranteedDucats ? `${baroKiosk.totalGuaranteedDucats}` : undefined,
    inventory: inventory.length ? String(inventory.length) : undefined,
    'mastery-vault': relicSynergies.length ? String(relicSynergies.length) : undefined
  };

  return (
    <aside className="w-60 shrink-0 h-full flex flex-col border-r border-white/[0.06] bg-[rgba(8,9,13,0.75)] backdrop-blur-xl">
      {/* Brand */}
      <div className="app-drag h-14 px-5 flex items-center gap-3">
        <div className="relative w-9 h-9 rounded-xl flex items-center justify-center bg-gradient-to-br from-orokin/25 to-orokin/5 border border-orokin/30 shadow-glow-gold">
          <LotusIcon className="w-5 h-5 text-orokin-light" />
        </div>
        <div className="leading-tight">
          <div className="font-display font-semibold text-[15px] tracking-[0.06em] text-white uppercase">Warframe Trader</div>
          <div className="text-[11px] text-zinc-500">Orbiter companion</div>
        </div>
      </div>
      <div className="orokin-rule mx-5" />

      {/* Navigation */}
      <nav className="flex-1 overflow-y-auto no-scrollbar px-3 py-4 space-y-5" aria-label="Main">
        {GROUPS.map(group => (
          <div key={group}>
            <div className="eyebrow px-3 mb-1.5 text-zinc-500">{group}</div>
            <div className="space-y-0.5 pl-3 -ml-3">
              {NAV.filter(n => n.group === group).map(item => {
                const Icon = item.icon;
                const isActive = item.id === 'chat' ? chatPanel !== 'closed' : activeTab === item.id;
                const badge = badges[item.id];
                return (
                  <button
                    key={item.id}
                    onClick={() => (item.id === 'chat' ? toggleChat() : setActiveTab(item.id))}
                    aria-current={isActive ? 'page' : undefined}
                    title={`${item.hint} (Ctrl+${item.shortcut || ","})`}
                    className="nav-item"
                  >
                    <Icon strokeWidth={1.75} className={`w-4 h-4 shrink-0 ${isActive ? 'text-zinc-100' : 'text-zinc-500'}`} />
                    <span className="truncate">{item.label}</span>
                    {badge && (
                      <span className={`ml-auto text-[10.5px] tabular-numbers px-1.5 rounded-md ${
                        isActive ? 'bg-white/[0.1] text-zinc-200' : 'bg-white/[0.04] text-zinc-500'
                      }`}>
                        {badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </nav>

      {/* Local-only footer */}
      <div className="m-3 p-3 rounded-xl border border-white/[0.06] bg-white/[0.02] space-y-2">
        <div className="flex items-center gap-2 text-[11px] text-zinc-300">
          <WifiOff className="w-3.5 h-3.5 text-zinc-400" strokeWidth={1.75} />
          <span>Inventory from AlecaFrame</span>
        </div>
        <div className="flex items-center gap-2 text-[11px] text-zinc-500">
          <HardDrive className="w-3.5 h-3.5" strokeWidth={1.75} />
          <span className="truncate">
            {aleca ? `Synced ${new Date(aleca.vault.readAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })} · read on this PC` : 'Waiting for AlecaFrame…'}
          </span>
        </div>
      </div>
    </aside>
  );
};
