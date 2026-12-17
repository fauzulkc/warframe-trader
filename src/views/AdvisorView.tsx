import React, { useEffect, useMemo, useState } from 'react';
import {
  Brain,
  RefreshCw,
  Coins,
  Gem,
  Package,
  Boxes,
  ShoppingCart,
  Wrench,
  Crosshair,
  Sword,
  Users,
  Flame,
  Target,
  AlertTriangle,
  CircleDot,
  Swords,
  Recycle,
  ArrowUpDown,
  ChevronDown,
  Search
} from 'lucide-react';
import { useStore } from '../store/useStore';
import type { Advice, FocusGroup } from '@shared/aleca';
import { ItemThumbnail, DucatIcon, PlatinumIcon } from '../components/WarframeIcons';

type SectionId =
  | 'focus'
  | 'bestBuys'
  | 'missingMods'
  | 'keepForDucats'
  | 'sellForPlat'
  | 'ducatFlips'
  | 'relicsToRun'
  | 'relicsToFocus'
  | 'bestOwnedWeapons'
  | 'adaptersToInstall'
  | 'arcaneGaps'
  | 'ampAdvice'
  | 'focusAdvice'
  | 'weaponsToBuy'
  | 'framePriorities';

interface Section {
  id: SectionId;
  label: string;
  question: string;
  icon: React.ComponentType<{ className?: string }>;
  accent: string;
}

/** The thirteen questions, in the order they are usually asked. */
const SECTIONS: Section[] = [
  { id: 'focus', label: 'Focus', question: 'What should I actually do next?', icon: Target, accent: 'text-orokin' },
  { id: 'bestBuys', label: 'Buy now', question: 'What will my platinum do the most good on right now?', icon: ShoppingCart, accent: 'text-plat' },
  { id: 'missingMods', label: 'Missing mods', question: 'Which mods are my builds missing, and is buying better than farming?', icon: Wrench, accent: 'text-orokin' },
  { id: 'keepForDucats', label: 'Ducats', question: 'What should I keep for ducats?', icon: Gem, accent: 'text-ducat' },
  { id: 'sellForPlat', label: 'Sell', question: 'What should I sell for platinum instead?', icon: Coins, accent: 'text-plat' },
  { id: 'ducatFlips', label: 'Buy to melt', question: 'What can I buy cheaply and melt for ducats?', icon: Recycle, accent: 'text-ducat' },
  { id: 'relicsToRun', label: 'Crack relics', question: 'What should I farm with the relics I have?', icon: Boxes, accent: 'text-orokin' },
  { id: 'relicsToFocus', label: 'Relic focus', question: 'Which relics should I focus on next?', icon: Target, accent: 'text-orokin' },
  { id: 'bestOwnedWeapons', label: 'My best weapons', question: 'Which weapons I own are the best rated?', icon: Sword, accent: 'text-plat' },
  { id: 'ampAdvice', label: 'Amp', question: 'What is my operator shooting with, and what should it be?', icon: Crosshair, accent: 'text-plat' },
  { id: 'focusAdvice', label: 'Focus', question: 'Which focus schools are open, and which have I never touched?', icon: CircleDot, accent: 'text-orokin' },
  { id: 'arcaneGaps', label: 'Arcanes', question: 'Which arcanes am I missing, and which can I fuse now?', icon: Flame, accent: 'text-orokin' },
  { id: 'adaptersToInstall', label: 'Install adapters', question: 'Which Incarnon adapters am I holding but have not installed?', icon: CircleDot, accent: 'text-orokin' },
  { id: 'weaponsToBuy', label: 'Weapons to buy', question: 'Which weapons should I buy next?', icon: Crosshair, accent: 'text-plat' },
  { id: 'framePriorities', label: 'Warframes', question: 'Which warframes matter for Steel Path, 1999, Zariman and Duviri?', icon: Users, accent: 'text-orokin' }
];

const CONFIDENCE_RANK: Record<string, number> = { high: 3, medium: 2, low: 1 };

interface Sort {
  id: string;
  label: string;
  /** Hidden when the current list has nothing to sort on. */
  applies: (list: Advice[]) => boolean;
  compare: (a: Advice, b: Advice) => number;
}

/**
 * Each section already arrives in the order the advisor thinks matters, which
 * is a different thing per section — expected plat a run, ducats, value per
 * platinum. "Priority" keeps that; the rest re-cut the same list by the one
 * number you happen to care about right now, and are hidden where that number
 * is not there to sort on.
 */
const SORTS: Sort[] = [
  { id: 'priority', label: 'Priority', applies: () => true, compare: (a, b) => b.score - a.score },
  {
    id: 'plat-desc',
    label: 'Most platinum',
    applies: list => list.some(a => (a.plat ?? 0) > 0),
    compare: (a, b) => (b.plat ?? 0) - (a.plat ?? 0)
  },
  {
    id: 'plat-asc',
    label: 'Cheapest first',
    applies: list => list.some(a => (a.plat ?? 0) > 0),
    // Rows with no price are not "free": they sort last, not first.
    compare: (a, b) => (a.plat ?? Infinity) - (b.plat ?? Infinity)
  },
  {
    id: 'ducats',
    label: 'Most ducats',
    applies: list => list.some(a => (a.ducats ?? 0) > 0),
    compare: (a, b) => (b.ducats ?? 0) - (a.ducats ?? 0)
  },
  {
    id: 'confidence',
    label: 'Surest first',
    applies: list => list.length > 1,
    compare: (a, b) => (CONFIDENCE_RANK[b.confidence] ?? 0) - (CONFIDENCE_RANK[a.confidence] ?? 0) || b.score - a.score
  },
  { id: 'name', label: 'A–Z', applies: list => list.length > 1, compare: (a, b) => a.subject.localeCompare(b.subject) }
];

const TAG_STYLE: Record<string, string> = {
  'in-budget': 'bg-plat/10 text-plat border-plat/25',
  stretch: 'bg-zinc-700/30 text-zinc-400 border-zinc-600/40',
  vaulted: 'bg-orokin/10 text-orokin border-orokin/25',
  buy: 'bg-plat/10 text-plat border-plat/25',
  farm: 'bg-zinc-700/30 text-zinc-300 border-zinc-600/40',
  ducats: 'bg-ducat/10 text-ducat border-ducat/25',
  sell: 'bg-plat/10 text-plat border-plat/25',
  owned: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25',
  missing: 'bg-rose-500/10 text-rose-300 border-rose-500/25',
  radshare: 'bg-sky-500/10 text-sky-300 border-sky-500/25',
  'best-rate': 'bg-ducat/10 text-ducat border-ducat/25',
  'most-per-trade': 'bg-sky-500/10 text-sky-300 border-sky-500/25',
  incarnon: 'bg-amber-500/10 text-amber-300 border-amber-500/25',
  unmastered: 'bg-amber-500/10 text-amber-300 border-amber-500/25'
};

const Tag: React.FC<{ tag: string }> = ({ tag }) => (
  <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${TAG_STYLE[tag] ?? 'bg-zinc-800/60 text-zinc-400 border-zinc-700/60'}`}>
    {tag}
  </span>
);

const Stat: React.FC<{ label: string; value: string; icon?: React.ComponentType<{ className?: string }>; accent?: string }> = ({ label, value, icon: Icon, accent = 'text-white' }) => (
  <div className="min-w-0">
    <div className="text-[10px] uppercase tracking-wider text-zinc-500">{label}</div>
    <div className={`text-lg font-bold tabular-numbers flex items-center gap-1.5 ${accent}`}>
      {Icon && <Icon className="w-4 h-4 opacity-70" />}
      <span className="truncate">{value}</span>
    </div>
  </div>
);

const AdviceRow: React.FC<{ advice: Advice }> = ({ advice }) => (
  <div className="group flex items-start gap-3 px-4 py-3 border-b border-white/[0.04] last:border-0 hover:bg-white/[0.02] transition-colors">
    <ItemThumbnail name={advice.subject.replace(/\s×\d+$/, '')} className="w-10 h-10 shrink-0 rounded-lg" />
    <div className="min-w-0 flex-1">
      <div className="flex items-baseline gap-2 flex-wrap">
        <span className="font-semibold text-sm text-white truncate">{advice.subject}</span>
        {advice.tags?.slice(0, 3).map(t => <Tag key={t} tag={t} />)}
      </div>
      <div className="text-[13px] text-zinc-200 mt-0.5">{advice.action}</div>
      <div className="text-[11px] text-zinc-500 mt-1 leading-relaxed">{advice.because}</div>
    </div>
    <div className="shrink-0 text-right space-y-0.5">
      {advice.plat ? (
        <div className="text-sm font-bold text-plat tabular-numbers flex items-center justify-end gap-1">
          <PlatinumIcon className="w-3.5 h-3.5" />
          {advice.plat}
        </div>
      ) : null}
      {advice.ducats ? (
        <div className="text-xs font-semibold text-ducat tabular-numbers flex items-center justify-end gap-1">
          <DucatIcon className="w-3.5 h-3.5" />
          {advice.ducats}
        </div>
      ) : null}
      <div className="text-[10px] text-zinc-600">{advice.confidence}</div>
    </div>
  </div>
);

export const AdvisorView: React.FC = () => {
  const { aleca, alecaStatus, isAlecaLoading, fetchAleca, refreshAleca } = useStore();
  const [section, setSection] = useState<SectionId>('focus');
  const [query, setQuery] = useState('');
  const [sortId, setSortId] = useState('priority');

  useEffect(() => {
    if (!aleca) fetchAleca();
  }, []);

  const report = aleca?.report;
  const active = SECTIONS.find(s => s.id === section)!;
  // Focus is groups of advice rather than a flat list, so it renders its own
  // way and the sort control does not apply: its whole point is the order.
  const focus = (report?.focus ?? []) as FocusGroup[];
  const isFocus = section === 'focus';
  const sectionItems = isFocus ? [] : ((report?.[section] ?? []) as Advice[]);
  // Only offer sorts this section can actually honour.
  const sorts = useMemo(() => SORTS.filter(s => s.applies(sectionItems)), [sectionItems]);
  const sort = sorts.find(s => s.id === sortId) ?? SORTS[0];

  const items = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = q
      ? sectionItems.filter(a => `${a.subject} ${a.action} ${a.because} ${(a.tags ?? []).join(' ')}`.toLowerCase().includes(q))
      : sectionItems;
    // Priority is the order the advisor produced; leave it exactly as it came,
    // because some sections deliberately concatenate two incomparable rankings.
    return sort.id === 'priority' ? list : [...list].sort(sort.compare);
  }, [report, section, query, sort]);

  if (!report) {
    // AlecaFrame is optional: everything else in the app works without it. Say
    // that plainly here, because this is the one screen where someone who has
    // never heard of it ends up, and "no folder found" reads like a fault.
    const notInstalled = alecaStatus ? !alecaStatus.installed : false;
    return (
      <div className="p-8 rounded-2xl panel text-center space-y-3">
        <Brain className="w-10 h-10 mx-auto text-orokin/70" />
        <h2 className="font-display text-xl text-white">Vault Advisor</h2>
        {notInstalled ? (
          <div className="text-sm text-zinc-400 max-w-xl mx-auto space-y-3">
            <p>
              This one tab is an optional extra. If you use{' '}
              {/* setWindowOpenHandler sends https targets to the OS browser. */}
              <a href="https://alecaframe.com" target="_blank" rel="noreferrer" className="text-orokin hover:underline">
                AlecaFrame
              </a>{' '}
              — the free Overwolf overlay — the advisor reads your whole account from its local snapshot and ranks what to
              buy, sell, melt and farm. Nothing is sent anywhere; it only reads a file on this PC.
            </p>
            <p className="text-zinc-500">
              Without it, every other tab still works: screenshot scanning, price checks, trade logging, riven grading,
              Baro, mastery and the rest.
            </p>
          </div>
        ) : (
          <p className="text-sm text-zinc-400 max-w-xl mx-auto">
            {isAlecaLoading
              ? 'Reading your account from the AlecaFrame snapshot…'
              : alecaStatus?.waitingForAleca
                ? 'Waiting for AlecaFrame to write its first snapshot — launch Warframe with AlecaFrame running and this fills in by itself.'
                : alecaStatus?.problem ??
                  alecaStatus?.error ??
                  'Reads your whole account out of AlecaFrame — relics, prime parts, mods, weapons, warframes, plat and ducats — then ranks what to buy, sell, melt and farm.'}
          </p>
        )}
        {!notInstalled && (
          <button onClick={refreshAleca} disabled={isAlecaLoading} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2">
            <RefreshCw className={`w-4 h-4 ${isAlecaLoading ? 'animate-spin' : ''}`} />
            {isAlecaLoading ? 'Reading…' : 'Read my vault'}
          </button>
        )}
        {alecaStatus && !notInstalled && (
          <p className="text-[11px] text-zinc-600">
            AlecaFrame folder: {alecaStatus.root} · snapshot {alecaStatus.hasSnapshot ? 'found' : 'missing'} · item data {alecaStatus.hasItemData ? 'found' : 'missing'}
          </p>
        )}
      </div>
    );
  }

  const s = report.summary;
  const changes = (aleca?.changes ?? []).filter(c => c.kind !== 'currency').slice(0, 6);
  // The game log is ahead of the snapshot: say so rather than showing stale
  // numbers as if they were current.
  const activity = report.activity ?? null;
  // Say the cadence in the UI rather than hard-coding it twice: the watcher owns it.
  const syncCadence = `${Math.max(1, Math.round((alecaStatus?.pollEveryMs ?? 60_000) / 1000))}s`;

  return (
    <div className="space-y-5 stagger">
      {/* Account header */}
      <div className="p-5 rounded-2xl panel space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <Brain className="w-5 h-5 text-orokin" />
              <span className="font-display text-xl text-white tracking-wide">Vault Advisor</span>
              <span className="chip text-[10px]">MR {s.masteryRank}</span>
              {alecaStatus?.watching ? (
                <span
                  title={
                    alecaStatus?.polling
                      ? `Watching AlecaFrame's snapshot, and checking it every ${syncCadence} in case a file event is missed.`
                      : "Watching AlecaFrame's snapshot. Interval checks are off — turn them on in Settings if a sync is ever missed."
                  }
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-emerald-500/10 text-emerald-300 border border-emerald-500/25 inline-flex items-center gap-1"
                >
                  <CircleDot className="w-3 h-3" /> live
                </span>
              ) : alecaStatus?.waitingForAleca ? (
                <span
                  title="AlecaFrame has not written a snapshot yet. Sync will start by itself once it does."
                  className="text-[10px] font-semibold px-2 py-0.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/25 inline-flex items-center gap-1"
                >
                  <CircleDot className="w-3 h-3" /> waiting for AlecaFrame
                </span>
              ) : null}
            </div>
            <p className="text-xs text-zinc-500 mt-1">
              AlecaFrame synced {new Date(report.vaultReadAt).toLocaleString()} · prices {report.priceDate} ({report.priceItems.toLocaleString()} items)
              {alecaStatus?.polling && ` · auto-syncs every ${syncCadence}`}
            </p>
          </div>
          <button onClick={refreshAleca} disabled={isAlecaLoading} className="btn-secondary px-3 py-1.5 text-xs inline-flex items-center gap-2">
            <RefreshCw className={`w-3.5 h-3.5 ${isAlecaLoading ? 'animate-spin' : ''}`} />
            Re-read
          </button>
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-4">
          <Stat label="Platinum" value={s.platinum.toLocaleString()} icon={PlatinumIcon} accent="text-plat" />
          <Stat label="Ducats" value={s.ducats.toLocaleString()} icon={DucatIcon} accent="text-ducat" />
          <Stat label="Endo" value={s.endo.toLocaleString()} />
          <Stat label={`Relics (${s.relicTypes} kinds)`} value={String(s.relicCount)} icon={Boxes} />
          <Stat label="Prime parts" value={String(s.partCount)} icon={Package} />
          <Stat label="Relic backlog" value={`${s.relicBacklogPlat}p`} icon={Flame} accent="text-orokin" />
          <Stat label="Mastered" value={`${s.gearMastered} / ${s.gearOwned}`} />
        </div>

        {activity && (
          <div className="flex items-start gap-2 pt-1 border-t border-white/[0.04]">
            <Swords className="w-3.5 h-3.5 mt-0.5 shrink-0 text-amber-300" />
            <p className="text-[11px] text-amber-200/90 leading-relaxed">
              <span className="font-semibold">
                {activity.inMission && !activity.missions ? 'In a mission now' : `${activity.missions} mission${activity.missions === 1 ? '' : 's'} since this snapshot`}
                {activity.fissures > 0 && ` · ${activity.fissures} fissure${activity.fissures === 1 ? '' : 's'}`}
                {activity.steelPath > 0 && ` · ${activity.steelPath} Steel Path`}
              </span>
              <span className="text-zinc-500">
                {' '}— read from Warframe's own log. AlecaFrame only writes a snapshot when the game syncs, so anything gained in{' '}
                {activity.missions === 1 ? 'that run' : 'those runs'} is not counted above yet.
              </span>
              {activity.recent.length > 0 && (
                <span className="block mt-1 text-zinc-600">
                  {activity.recent
                    .map(r => `${r.displayName ?? r.node}${r.outcome === 'unfinished' ? ' (underway)' : ''}`)
                    .join(' · ')}
                </span>
              )}
            </p>
          </div>
        )}

        {changes.length > 0 && (
          <div className="flex items-center gap-2 flex-wrap pt-1 border-t border-white/[0.04]">
            <span className="text-[10px] uppercase tracking-wider text-zinc-500">Since last sync</span>
            {changes.map(c => (
              <span
                key={`${c.kind}:${c.name}`}
                className={`text-[11px] font-semibold px-2 py-0.5 rounded-full border ${c.delta > 0 ? 'bg-emerald-500/10 text-emerald-300 border-emerald-500/25' : 'bg-rose-500/10 text-rose-300 border-rose-500/25'}`}
              >
                {c.delta > 0 ? '+' : ''}{c.delta} {c.name}
              </span>
            ))}
          </div>
        )}
      </div>

      {/* The nine questions */}
      <div className="flex items-center gap-2 flex-wrap">
        {SECTIONS.map(sec => {
          const Icon = sec.icon;
          const count =
            sec.id === 'focus'
              ? focus.reduce((n, g) => n + g.items.length, 0)
              : (report[sec.id] as Advice[]).length;
          const on = sec.id === section;
          return (
            <button
              key={sec.id}
              onClick={() => setSection(sec.id)}
              title={sec.question}
              className={`px-3 py-1.5 rounded-xl text-xs font-semibold inline-flex items-center gap-1.5 border transition-colors ${
                on ? 'bg-white/[0.08] text-white border-white/20' : 'bg-white/[0.02] text-zinc-400 border-white/[0.06] hover:text-zinc-200'
              }`}
            >
              <Icon className={`w-3.5 h-3.5 ${on ? sec.accent : 'opacity-60'}`} />
              {sec.label}
              <span className="tabular-numbers text-[10px] text-zinc-500">{count}</span>
            </button>
          );
        })}
      </div>

      {/* Answers */}
      <div className="rounded-2xl panel overflow-hidden">
        <div className="px-4 py-3 border-b border-white/[0.06] flex items-center justify-between gap-3 flex-wrap">
          <div className="min-w-0">
            <div className="text-sm font-semibold text-white">{active.question}</div>
            <div className="text-[11px] text-zinc-500">
              {isFocus ? (
                <>Drawn from the answers below — three groups, because they spend three different things</>
              ) : (
                <>
                  {items.length} of {sectionItems.length} shown
                  {sort.id !== 'priority' && <span className="text-zinc-600"> · sorted by {sort.label.toLowerCase()}</span>}
                </>
              )}
            </div>
          </div>
          <div className={`flex items-center gap-2 ${isFocus ? 'hidden' : ''}`}>
          <label className="relative" title="Re-rank this answer">
            <ArrowUpDown className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500 pointer-events-none" />
            <select
              value={sort.id}
              onChange={e => setSortId(e.target.value)}
              className="appearance-none bg-black/30 border border-white/[0.08] rounded-lg pl-8 pr-7 py-1.5 text-xs text-zinc-200 focus:outline-none focus:border-plat/40 cursor-pointer hover:text-white"
            >
              {sorts.map(s => (
                <option key={s.id} value={s.id} className="bg-zinc-900">
                  {s.label}
                </option>
              ))}
            </select>
            <ChevronDown className="w-3 h-3 absolute right-2.5 top-1/2 -translate-y-1/2 text-zinc-600 pointer-events-none" />
          </label>
          <label className="relative">
            <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
            <input
              value={query}
              onChange={e => setQuery(e.target.value)}
              placeholder="Filter"
              className="bg-black/30 border border-white/[0.08] rounded-lg pl-8 pr-3 py-1.5 text-xs text-zinc-200 placeholder:text-zinc-600 focus:outline-none focus:border-plat/40 w-44"
            />
          </label>
          </div>
        </div>
        {isFocus ? (
          focus.length ? (
            focus.map(group => (
              <div key={group.id}>
                <div className="px-4 py-2 bg-white/[0.02] border-b border-white/[0.04] flex items-baseline justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-white">{group.title}</span>
                    <span className="text-[11px] text-zinc-500"> — {group.why}</span>
                  </div>
                  {group.worthPlat ? (
                    <span className="text-xs font-bold text-plat tabular-numbers shrink-0 inline-flex items-center gap-1">
                      <PlatinumIcon className="w-3.5 h-3.5" />
                      {group.worthPlat}
                    </span>
                  ) : null}
                </div>
                {group.items.map(a => (
                  <AdviceRow key={`${group.id}:${a.id}`} advice={a} />
                ))}
              </div>
            ))
          ) : (
            <div className="px-4 py-10 text-center text-sm text-zinc-500">Nothing pressing — the account is in good order.</div>
          )
        ) : items.length ? (
          items.map(a => <AdviceRow key={a.id} advice={a} />)
        ) : (
          <div className="px-4 py-10 text-center text-sm text-zinc-500">Nothing here — either it is all handled, or the filter is too narrow.</div>
        )}
      </div>

      {/* Relic demand table: the "why do people want this relic" answer in full */}
      <details className="rounded-2xl panel overflow-hidden">
        <summary className="px-4 py-3 cursor-pointer text-sm font-semibold text-white flex items-center gap-2">
          <Boxes className="w-4 h-4 text-orokin" />
          Why people want each relic
          <span className="text-[11px] font-normal text-zinc-500">({report.relicDemand.length} you hold)</span>
        </summary>
        <div className="overflow-x-auto border-t border-white/[0.06]">
          <table className="w-full text-xs">
            <thead className="text-[10px] uppercase tracking-wider text-zinc-500 bg-black/20">
              <tr>
                <th className="text-left px-4 py-2">Relic</th>
                <th className="text-right px-3 py-2">Held</th>
                <th className="text-right px-3 py-2">Intact</th>
                <th className="text-right px-3 py-2">Radiant</th>
                <th className="text-right px-3 py-2">Radshare</th>
                <th className="text-right px-3 py-2">Ducats</th>
                <th className="text-left px-4 py-2">What buyers want from it</th>
              </tr>
            </thead>
            <tbody>
              {report.relicDemand.map(r => (
                <tr key={r.relic} className="border-b border-white/[0.03] last:border-0 hover:bg-white/[0.02]">
                  <td className="px-4 py-2 font-semibold text-white whitespace-nowrap">
                    {r.relic}
                    {r.vaulted && <span className="ml-1.5 text-[10px] text-orokin">vaulted</span>}
                  </td>
                  <td className="px-3 py-2 text-right tabular-numbers text-zinc-300">{r.owned}</td>
                  <td className="px-3 py-2 text-right tabular-numbers text-zinc-400">{r.expectedPlat}p</td>
                  <td className="px-3 py-2 text-right tabular-numbers text-zinc-300">{r.expectedPlatRadiant}p</td>
                  <td className="px-3 py-2 text-right tabular-numbers text-plat font-semibold">{r.expectedPlatRadshare}p</td>
                  <td className="px-3 py-2 text-right tabular-numbers text-ducat">{r.expectedDucats}</td>
                  <td className="px-4 py-2 text-zinc-400">
                    {r.driver ? `${r.driver.name} — ${r.driver.plat}p, ${r.driver.demand} trades/day (${r.driver.rarity})` : 'nothing in the table trades'}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>

      {/* Caveats: the numbers are only as good as their sources */}
      <div className="p-4 rounded-2xl panel space-y-1.5">
        <div className="text-xs font-semibold text-zinc-300 flex items-center gap-1.5">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-400/80" />
          What these numbers rest on
        </div>
        {report.caveats.map(c => (
          <p key={c} className="text-[11px] text-zinc-500 leading-relaxed">{c}</p>
        ))}
      </div>
    </div>
  );
};
