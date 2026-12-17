import React, { useState } from 'react';
import { useStore } from '../store/useStore';
import {
  ShieldCheck,
  Layers,
  PackageCheck,
  Sparkles,
  Search,
  ExternalLink,
  ChevronRight,
  Flame,
  Clock
} from 'lucide-react';
import { ItemThumbnail, PlatinumIcon, DucatIcon } from '../components/WarframeIcons';

export const MasteryVaultView: React.FC = () => {
  const { inventory, relicSynergies } = useStore();
  const [activeCategory, setActiveCategory] = useState<'all' | 'warframes' | 'weapons' | 'companions'>('all');

  // Find unmastered items
  const unmasteredItems = inventory.filter(i => !i.isMastered);

  const filteredUnmastered = unmasteredItems.filter(item => {
    if (activeCategory === 'warframes') return item.category === 'Warframes' || item.name.includes('Warframe');
    if (activeCategory === 'weapons') return ['Primary', 'Secondary', 'Melee'].includes(item.category);
    if (activeCategory === 'companions') return ['Sentinels', 'Archwing'].includes(item.category);
    return true;
  });

  return (
    <div className="space-y-8 stagger">
      {/* Modern Header Banner */}
      <div className="p-6 rounded-2xl panel flex flex-col md:flex-row justify-between items-start md:items-center gap-6">
        <div>
          <div className="flex items-center gap-2">
            <span className="font-semibold text-lg text-white tracking-tight">Mastery Vault & Relic Completer</span>
            <span className="text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/20">
              Protection Active
            </span>
          </div>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl">
            Strict mastery safeguards. Unmastered blueprints and components are locked from liquidation until crafted and leveled to Rank 30.
          </p>
        </div>

        <div className="text-right self-end md:self-center">
          <div className="text-2xl font-bold text-emerald-400 tabular-numbers">
            {unmasteredItems.length}
          </div>
          <span className="text-[11px] text-zinc-400">Items Protected for Mastery</span>
        </div>
      </div>

      {/* SECTION 1: Relic + Set Completer Engine */}
      <div className="space-y-4">
        <div>
          <h2 className="text-base font-semibold text-white tracking-tight flex items-center gap-2">
            <Sparkles className="w-4 h-4 text-plat" />
            <span>Relic Set Completer Engine</span>
          </h2>
          <p className="text-xs text-zinc-400">
            Combine spare Foundry blueprints with your 2018-era vaulted relics to assemble full 70–100p sets
          </p>
        </div>

        {relicSynergies.length === 0 ? (
          <div className="p-8 rounded-2xl bg-zinc-900/40 border border-white/[0.06] text-center text-xs text-zinc-400">
            No relic + blueprint combinations currently identified.
          </div>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
            {relicSynergies.map((syn) => (
              <div
                key={syn.targetSetName}
                className="p-5 rounded-2xl panel hover:border-plat/40 transition-all space-y-3"
              >
                <div className="flex justify-between items-start gap-3">
                  <div className="flex items-center gap-3">
                    <ItemThumbnail name={syn.targetSetName} size="xl" interactive />
                    <div>
                      <h3 className="text-sm font-semibold text-white tracking-tight flex items-center gap-2">
                        {syn.targetSetName} Set
                      </h3>
                      <span className="text-xs text-plat font-semibold tabular-numbers inline-flex items-center gap-1">
                        <PlatinumIcon className="w-3.5 h-3.5" />
                        <span>Full Set Value: ~{syn.setMarketPrice}p</span>
                      </span>
                    </div>
                  </div>
                  <span className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-plat/10 text-plat border border-plat/20 shrink-0">
                    Vaulted Combo
                  </span>
                </div>

                {/* Blueprints in Foundry */}
                <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.04] text-xs">
                  <span className="text-[11px] text-zinc-400 block mb-1">Parts in Your Foundry:</span>
                  <div className="flex flex-wrap gap-1.5">
                    {syn.ownedBlueprintsInFoundry.map((bp: string, idx: number) => (
                      <span key={idx} className="px-2 py-0.5 rounded bg-white/[0.04] text-[11px] text-zinc-200">
                        {bp}
                      </span>
                    ))}
                  </div>
                </div>

                {/* Relics Owned That Drop Missing Parts */}
                <div className="p-2.5 rounded-xl bg-white/[0.02] border border-white/[0.04] text-xs">
                  <span className="text-[11px] text-zinc-400 block mb-1">Owned Relics to Crack:</span>
                  <div className="space-y-1.5">
                    {syn.relicsOwnedThatDropMissingParts.map((r: any, idx: number) => (
                      <div key={idx} className="flex justify-between items-center text-[11px]">
                        <div className="flex items-center gap-2">
                          <ItemThumbnail name={r.relicName} category="Relics" size="md" interactive />
                          <span className="text-zinc-200 font-medium">
                            {r.quantity}x {r.relicName}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5">
                          <span className="text-zinc-400">drops {r.dropsPartName}</span>
                          <span className={`px-1.5 py-px rounded text-[10px] font-bold ${
                            r.rarity === 'Rare' ? 'bg-amber-500/20 text-amber-300' : 'bg-plat/20 text-plat'
                          }`}>
                            {r.rarity}
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>

                {/* Action Plan */}
                <p className="text-xs text-plat/90 leading-relaxed font-medium pt-1">
                  💡 {syn.actionPlan}
                </p>
              </div>
            ))}
          </div>
        )}
      </div>

      {/* SECTION 2: Mastery Rank Protection Checklist */}
      <div className="space-y-4">
        <div className="flex flex-col sm:flex-row justify-between items-start sm:items-center gap-3">
          <div>
            <h2 className="text-base font-semibold text-white tracking-tight flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 text-emerald-400" />
              <span>Protected Mastery Checklist</span>
            </h2>
            <p className="text-xs text-zinc-400">
              Items reserved for crafting and leveling to Mastery Rank 30
            </p>
          </div>

          <div className="segmented-control">
            <button
              onClick={() => setActiveCategory('all')}
              className={`segmented-item ${activeCategory === 'all' ? 'segmented-item-active' : ''}`}
            >
              All Protected ({unmasteredItems.length})
            </button>
            <button
              onClick={() => setActiveCategory('warframes')}
              className={`segmented-item ${activeCategory === 'warframes' ? 'segmented-item-active' : ''}`}
            >
              Warframes
            </button>
            <button
              onClick={() => setActiveCategory('weapons')}
              className={`segmented-item ${activeCategory === 'weapons' ? 'segmented-item-active' : ''}`}
            >
              Weapons
            </button>
            <button
              onClick={() => setActiveCategory('companions')}
              className={`segmented-item ${activeCategory === 'companions' ? 'segmented-item-active' : ''}`}
            >
              Companions
            </button>
          </div>
        </div>

        <div className="rounded-2xl border border-white/[0.08] bg-zinc-900/50 backdrop-blur-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs">
              <thead className="bg-white/[0.02] border-b border-white/[0.06] text-zinc-400 font-medium">
                <tr>
                  <th className="py-3 px-4">Item Name</th>
                  <th className="py-3 px-4">Category</th>
                  <th className="py-3 px-4">Reserved Quantity</th>
                  <th className="py-3 px-4">Mastery Status</th>
                  <th className="py-3 px-4">Recommended Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-white/[0.04]">
                {filteredUnmastered.map((item) => (
                  <tr key={item.slug} className="hover:bg-white/[0.02] transition-colors">
                    <td className="py-3 px-4">
                      <div className="flex items-center gap-3">
                        <ItemThumbnail name={item.name} category={item.category} size="lg" interactive />
                        <span className="font-semibold text-white">
                          {item.name}
                        </span>
                      </div>
                    </td>
                    <td className="py-3 px-4 text-zinc-400">
                      {item.category}
                    </td>
                    <td className="py-3 px-4">
                      <span className="font-semibold text-emerald-400 tabular-numbers">
                        {item.quantity}x Reserved
                      </span>
                    </td>
                    <td className="py-3 px-4">
                      <span className="inline-flex items-center gap-1.5 px-2 py-0.5 rounded-full bg-purple-500/10 text-purple-300 border border-purple-500/20 text-[11px] font-medium">
                        <Clock className="w-3 h-3" />
                        Unmastered
                      </span>
                    </td>
                    <td className="py-3 px-4 text-zinc-300">
                      Craft and level to Rank 30 before considering liquidation
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
};
