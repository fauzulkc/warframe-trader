import React, { useState, useEffect } from 'react';
import { useStore } from '../store/useStore';
import {
  Crosshair,
  Shield,
  Zap,
  Sparkles,
  Check,
  ArrowRight,
  Coins,
  Layers,
  ChevronRight,
  TrendingUp,
  Cpu
} from 'lucide-react';
import { ItemThumbnail, PlatinumIcon } from '../components/WarframeIcons';
import type { ArsenalBuildRecommendation } from '@shared/types';

export const ArsenalBuildView: React.FC = () => {
  const { inventory, selectedBuildItem, setSelectedBuildItem, settings, savePlayerMR } = useStore();
  const [playerMR, setPlayerMR] = useState(settings.playerMasteryRank ?? 16);
  const [buildData, setBuildData] = useState<ArsenalBuildRecommendation | null>(null);

  const popularTargets = [
    'Soma Prime',
    'Torid',
    'Rubico Prime',
    'Dual Toxocyst',
    'Pyrana Prime',
    'Ceramic Dagger',
    'Saryn Prime'
  ];

  const fetchBuild = async (name: string, mr: number) => {
    if (window.electronAPI) {
      const data = await window.electronAPI.getBuildRecommendation(name, mr);
      setBuildData(data);
    }
  };

  useEffect(() => {
    fetchBuild(selectedBuildItem, playerMR);
  }, [selectedBuildItem, playerMR]);

  useEffect(() => {
    setPlayerMR(settings.playerMasteryRank ?? 16);
  }, [settings.playerMasteryRank]);

  // Same rank as Settings: changing it here saves it too.
  useEffect(() => {
    if (playerMR === settings.playerMasteryRank) return;
    const t = setTimeout(() => savePlayerMR(playerMR), 400);
    return () => clearTimeout(t);
  }, [playerMR]);

  return (
    <div className="space-y-6 stagger">
      {/* Modern Header Banner */}
      <div className="p-6 rounded-2xl panel flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-lg text-white tracking-tight">Arsenal Build Solver</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-plat/10 text-plat border border-plat/20">
              Owned vs Meta
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl">
            Solves the highest performing build you can equip <strong className="text-white">right now</strong> using only owned inventory mods, compared with the Overframe endgame meta.
          </p>
        </div>

        {/* Player Mastery Rank Selector */}
        <div className="flex items-center gap-3 p-3 rounded-xl bg-white/[0.03] border border-white/[0.06] text-xs">
          <span className="text-zinc-400 font-medium">Player MR:</span>
          <div className="flex items-center gap-2.5">
            <input
              type="range"
              min="1"
              max="34"
              value={playerMR}
              onChange={(e) => setPlayerMR(parseInt(e.target.value, 10))}
              className="accent-plat w-28 cursor-pointer"
            />
            <span className="font-bold text-plat text-sm tabular-numbers">MR {playerMR}</span>
          </div>
        </div>
      </div>

      {/* Target Selector Pills */}
      <div className="flex items-center gap-2 overflow-x-auto no-scrollbar pb-1">
        <span className="text-xs font-medium text-zinc-400 shrink-0">Select Target:</span>
        <div className="segmented-control">
          {popularTargets.map((target) => (
            <button
              key={target}
              onClick={() => setSelectedBuildItem(target)}
              className={`segmented-item ${selectedBuildItem === target ? 'segmented-item-active' : ''}`}
            >
              {target}
            </button>
          ))}
        </div>
      </div>

      {/* Side-by-Side Build Comparison Grid */}
      {buildData && (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
          {/* Column 1: Your Optimal Build (Owned Inventory Mods Only) */}
          <div className="p-5 rounded-2xl panel space-y-4">
            <div className="flex justify-between items-start pb-3 border-b border-white/[0.06] gap-3">
              <div className="flex items-center gap-3">
                <ItemThumbnail name={selectedBuildItem} size="xl" interactive />
                <div>
                  <h3 className="text-base font-bold text-white tracking-tight">
                    {buildData.bestEquippedNow.title}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    {buildData.bestEquippedNow.description}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/20 shrink-0">
                100% Owned
              </span>
            </div>

            {/* Computed Stats Card */}
            <div className="p-3.5 rounded-xl bg-white/[0.02] border border-white/[0.04] grid grid-cols-2 gap-2 text-xs">
              {Object.entries(buildData.bestEquippedNow.computedStats).map(([key, val]) => (
                <div key={key}>
                  <span className="text-[10px] text-zinc-400 block uppercase font-medium">
                    {key.replace(/([A-Z])/g, ' $1')}:
                  </span>
                  <span className="text-white font-semibold text-xs mt-0.5 block">
                    {Array.isArray(val) ? val.join(', ') : String(val)}
                  </span>
                </div>
              ))}
            </div>

            {/* Mod Slots Matrix (8 Slots) */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {buildData.bestEquippedNow.mods.map((mod: any, idx: number) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border text-xs flex flex-col justify-between min-h-[90px] transition-all ${
                    mod.isOwned
                      ? 'bg-zinc-800/60 border-white/[0.1] text-white shadow-sm'
                      : 'bg-white/[0.02] border-white/[0.05] text-zinc-500'
                  }`}
                >
                  <div>
                    <span className="font-semibold block truncate text-xs">{mod.name}</span>
                    <span className="text-[10px] text-zinc-400 block mt-0.5">
                      {mod.polarity} • {mod.capacityDrain || mod.drain}d
                    </span>
                  </div>
                  <span className="text-[10px] text-emerald-400 font-medium truncate mt-2">
                    {mod.statDescription || mod.dpsImpact}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-xs pt-1 text-zinc-400">
              <span>Capacity Drain: {buildData.bestEquippedNow.totalDrain}/60</span>
              <span className="text-emerald-400 font-medium">Ready to Equip in Orbiter</span>
            </div>
          </div>

          {/* Column 2: Overframe Tier-1 Meta Benchmark */}
          <div className="p-5 rounded-2xl panel space-y-4">
            <div className="flex justify-between items-start pb-3 border-b border-white/[0.06] gap-3">
              <div className="flex items-center gap-3">
                <ItemThumbnail name={selectedBuildItem} size="xl" interactive />
                <div>
                  <h3 className="text-base font-bold text-white tracking-tight">
                    {buildData.onlineMetaBenchmark.title}
                  </h3>
                  <p className="text-xs text-zinc-400 mt-0.5">
                    Source: {buildData.onlineMetaBenchmark.source}
                  </p>
                </div>
              </div>
              <span className="text-[11px] font-semibold px-2.5 py-0.5 rounded-full bg-plat/10 text-plat border border-plat/20 shrink-0">
                {buildData.onlineMetaBenchmark.tier}
              </span>
            </div>

            {/* Missing Mods Shopping List */}
            {buildData.onlineMetaBenchmark.missingMods.length > 0 ? (
              <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/20 space-y-2">
                <div className="flex justify-between items-center text-xs">
                  <span className="font-semibold text-amber-300">
                    Missing {buildData.onlineMetaBenchmark.missingMods.length} Mods to Reach Absolute Meta:
                  </span>
                  <span className="font-bold text-plat text-xs tabular-numbers inline-flex items-center gap-1">
                    <PlatinumIcon className="w-3.5 h-3.5" />
                    <span>~{buildData.onlineMetaBenchmark.totalPlatToComplete}p</span>
                  </span>
                </div>
                <div className="space-y-1">
                  {buildData.onlineMetaBenchmark.missingMods.map((missing: any, idx: number) => (
                    <div key={idx} className="flex justify-between items-center text-xs text-zinc-300">
                      <span>• {missing.name} ({missing.dpsImpact})</span>
                      <span className="text-plat tabular-numbers inline-flex items-center gap-1">
                        <PlatinumIcon className="w-3 h-3" />
                        <span>~{missing.estimatedPlatCost}p</span>
                      </span>
                    </div>
                  ))}
                </div>
              </div>
            ) : (
              <div className="p-3.5 rounded-xl bg-emerald-500/10 border border-emerald-500/20 text-xs text-emerald-300 flex items-center gap-2">
                <Check className="w-4 h-4" />
                <span>You own 100% of the mods required for the Endgame S-Tier Meta build!</span>
              </div>
            )}

            {/* Meta Mod Slots Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {buildData.onlineMetaBenchmark.mods.map((mod: any, idx: number) => (
                <div
                  key={idx}
                  className={`p-3 rounded-xl border text-xs flex flex-col justify-between min-h-[90px] ${
                    mod.isOwned
                      ? 'bg-zinc-800/60 border-emerald-500/30 text-white'
                      : 'bg-amber-500/5 border-amber-500/20 text-amber-200/90'
                  }`}
                >
                  <div>
                    <span className="font-semibold block truncate text-xs">{mod.name}</span>
                    <span className="text-[10px] text-zinc-400 block mt-0.5">
                      {mod.polarity} • {mod.capacityDrain}d
                    </span>
                  </div>
                  <span className={`text-[10px] font-medium truncate mt-2 ${
                    mod.isOwned ? 'text-emerald-400' : 'text-amber-400'
                  }`}>
                    {mod.isOwned ? 'Owned in Inventory' : 'Missing from Inventory'}
                  </span>
                </div>
              ))}
            </div>

            <div className="flex items-center justify-between text-xs pt-1 text-zinc-400">
              <span>Optimized for Steel Path & Level 100+ Endurance</span>
              <span className="text-plat font-medium">Meta Target</span>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
