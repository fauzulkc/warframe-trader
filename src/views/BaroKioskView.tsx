import React, { useState } from 'react';
import { useStore } from '../store/useStore';
import {
  Gem,
  CheckCircle2,
  Circle,
  ShieldCheck,
  CheckSquare2,
  Square,
  Sparkles,
  Info,
  Layers,
  ArrowRight
} from 'lucide-react';
import { ItemThumbnail, DucatIcon } from '../components/WarframeIcons';

export const BaroKioskView: React.FC = () => {
  const { baroKiosk } = useStore();
  const [checkedItems, setCheckedItems] = useState<Record<string, boolean>>({});
  const [filterRarity, setFilterRarity] = useState<'ALL' | '15' | '45' | '100'>('ALL');

  const toggleCheck = (name: string) => {
    setCheckedItems(prev => ({ ...prev, [name]: !prev[name] }));
  };

  const selectAll = () => {
    const all: Record<string, boolean> = {};
    baroKiosk.items.forEach(i => { all[i.name] = true; });
    setCheckedItems(all);
  };

  const clearAll = () => {
    setCheckedItems({});
  };

  const filteredItems = baroKiosk.items.filter(item => {
    if (filterRarity === 'ALL') return true;
    return item.ducatValue.toString() === filterRarity;
  });

  const checkedCount = Object.values(checkedItems).filter(Boolean).length;
  const ducatsMeltedSoFar = baroKiosk.items
    .filter(i => checkedItems[i.name])
    .reduce((sum, i) => sum + i.totalDucats, 0);

  const progressPercent = baroKiosk.totalGuaranteedDucats > 0
    ? Math.min(100, Math.round((ducatsMeltedSoFar / baroKiosk.totalGuaranteedDucats) * 100))
    : 0;

  return (
    <div className="space-y-6 stagger">
      {/* Modern Summary Card */}
      <div className="p-6 rounded-2xl panel flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-lg text-white tracking-tight">Baro Ki'Teer Relay Kiosk</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-ducat/10 text-ducat border border-ducat/20">
              Guaranteed Harvest
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl">
            Check off items as you select them at the Relay Ducat Kiosk. Single unmastered copies and completed sets are strictly protected.
          </p>
        </div>

        <div className="flex items-center gap-4 self-end md:self-center">
          <div className="text-right">
            <div className="text-2xl font-bold text-ducat tabular-numbers flex items-center justify-end gap-1.5">
              <DucatIcon className="w-6 h-6" />
              <span>{baroKiosk.totalGuaranteedDucats}D</span>
            </div>
            <span className="text-[11px] text-zinc-400">Guaranteed Safe Total</span>
          </div>

          <div className="flex items-center gap-2">
            <button
              onClick={selectAll}
              className="btn-secondary text-xs py-2 px-3 rounded-xl"
            >
              Select All
            </button>
            {checkedCount > 0 && (
              <button
                onClick={clearAll}
                className="btn-ghost text-xs py-2 px-2.5 text-zinc-400"
              >
                Clear
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Progress Toward Relay Kiosk Harvest (Apple Health style progress bar) */}
      <div className="p-4 rounded-2xl panel space-y-2">
        <div className="flex justify-between items-center text-xs">
          <span className="text-zinc-300 font-medium flex items-center gap-2">
            <DucatIcon className="w-4 h-4" />
            <span>Kiosk Tally Progress:</span>
            <strong className="text-white tabular-numbers">{ducatsMeltedSoFar} / {baroKiosk.totalGuaranteedDucats} Ducats</strong>
          </span>
          <span className="text-zinc-400 tabular-numbers">
            {checkedCount} of {baroKiosk.items.length} items checked ({progressPercent}%)
          </span>
        </div>

        <div className="w-full h-2 rounded-full bg-white/[0.06] overflow-hidden">
          <div
            className="h-full bg-gradient-to-r from-ducat to-amber-300 rounded-full transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Filter Chips Bar */}
      <div className="flex items-center gap-2">
        <span className="text-xs text-zinc-400 font-medium">Filter by Ducats:</span>
        <div className="segmented-control">
          {(['ALL', '15', '45', '100'] as const).map(f => (
            <button
              key={f}
              onClick={() => setFilterRarity(f)}
              className={`segmented-item ${filterRarity === f ? 'segmented-item-active' : ''}`}
            >
              {f === 'ALL' ? 'All Values' : `${f}D`}
            </button>
          ))}
        </div>
      </div>

      {/* Interactive Kiosk List */}
      <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 backdrop-blur-xl overflow-hidden shadow-sm">
        <div className="divide-y divide-white/[0.04]">
          {filteredItems.map((item) => {
            const isChecked = Boolean(checkedItems[item.name]);

            return (
              <div
                key={item.slug}
                onClick={() => toggleCheck(item.name)}
                className={`p-4 flex items-center justify-between gap-4 cursor-pointer transition-colors ${
                  isChecked ? 'bg-ducat/5' : 'hover:bg-white/[0.02]'
                }`}
              >
                {/* Checkbox, Real Image, and Item Name */}
                <div className="flex items-center gap-3.5 min-w-0">
                  <div className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 transition-all ${
                    isChecked
                      ? 'bg-ducat border-ducat text-black shadow-sm'
                      : 'border-white/[0.2] bg-white/[0.03]'
                  }`}>
                    {isChecked && <CheckCircle2 className="w-3.5 h-3.5" />}
                  </div>

                  <ItemThumbnail name={item.name} size="lg" interactive />

                  <div className="min-w-0">
                    <span className={`text-sm font-medium block truncate ${
                      isChecked ? 'text-zinc-400 line-through' : 'text-white'
                    }`}>
                      {item.name}
                    </span>
                    <div className="flex items-center gap-2 text-xs text-zinc-400 mt-0.5">
                      <span className="text-zinc-300 font-medium">
                        Melt {item.meltQuantity}x
                      </span>
                      {item.keepQuantity > 0 && (
                        <span className="text-[11px] text-purple-300 px-1.5 py-px rounded bg-purple-500/10 border border-purple-500/20">
                          Keep {item.keepQuantity}x for Mastery
                        </span>
                      )}
                      <span className="hidden sm:inline text-zinc-400">• {item.reason}</span>
                    </div>
                  </div>
                </div>

                {/* Ducat Values & Efficiency Ratio */}
                <div className="flex items-center gap-6 shrink-0 text-right">
                  <div>
                    <span className="font-bold text-sm text-ducat tabular-numbers inline-flex items-center justify-end gap-1">
                      <DucatIcon className="w-3.5 h-3.5" />
                      <span>+{item.totalDucats}D</span>
                    </span>
                    <span className="text-[10px] text-zinc-400 tabular-numbers block">
                      {item.ducatValue}D each
                    </span>
                  </div>

                  <div className="hidden sm:block">
                    <span className="text-xs font-medium text-emerald-400 tabular-numbers block">
                      {item.ducatPerPlatRatio.toFixed(1)} D/p
                    </span>
                    <span className="text-[10px] text-zinc-400">Ratio</span>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
};
