import React, { useEffect, useMemo, useState } from 'react';
import {
  Hammer,
  Clock,
  CheckCircle2,
  TrendingUp,
  Map as MapIcon,
  Boxes,
  Search,
  Star,
  X,
  ExternalLink,
  RefreshCw,
  CircleAlert,
  Gem,
  ChevronRight
} from 'lucide-react';
import { useStore } from '../store/useStore';
import {
  buildPlan,
  farmRoute,
  sourcesFor,
  usedBy,
  NEEDS_FARMING,
  STAGE_ORDER,
  RESOURCE_TIPS,
  type ItemPlan,
  type ItemStage,
  type PartStatus,
  type RecipeData,
  type SourceRow,
  type FarmStop
} from '@shared/planner';
import type { AlecaVault } from '@shared/aleca';

const IMG = 'https://cdn.warframestat.us/img/';

type Mode = 'now' | 'plan' | 'resources' | 'route';

const MODES: { id: Mode; label: string; hint: string; icon: React.ComponentType<{ className?: string }> }[] = [
  { id: 'now', label: 'Now', hint: 'Foundry queue, gear to level, things you can build today', icon: Hammer },
  { id: 'plan', label: 'Build plan', hint: 'Every unmastered item and how close it is', icon: Boxes },
  { id: 'resources', label: 'Resources', hint: 'What each resource and part is for, and where it drops', icon: Gem },
  { id: 'route', label: 'Farm route', hint: 'Where to go for your starred items, best stop first', icon: MapIcon }
];

const STAGE_META: Record<ItemStage, { label: string; tone: string }> = {
  claim: { label: 'Ready to claim', tone: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30' },
  building: { label: 'In foundry', tone: 'bg-plat/10 text-plat border-plat/25' },
  buildable: { label: 'Build now', tone: 'bg-emerald-500/12 text-emerald-300 border-emerald-500/30' },
  'craft-parts': { label: 'Craft parts', tone: 'bg-orokin/10 text-orokin-light border-orokin/30' },
  partial: { label: 'Started', tone: 'bg-zinc-700/40 text-zinc-300 border-zinc-600/50' },
  missing: { label: 'Not started', tone: 'bg-zinc-800/50 text-zinc-500 border-zinc-700/50' },
  level: { label: 'Level it', tone: 'bg-amber-500/10 text-amber-300 border-amber-500/30' },
  mastered: { label: 'Mastered', tone: 'bg-zinc-800/40 text-zinc-500 border-zinc-700/40' }
};

const PART_TONE: Record<PartStatus['state'], { label: string; tone: string }> = {
  have: { label: 'have', tone: 'text-emerald-300' },
  craft: { label: 'craft it', tone: 'text-orokin-light' },
  building: { label: 'building', tone: 'text-plat' },
  short: { label: 'short', tone: 'text-amber-300' },
  missing: { label: 'missing', tone: 'text-rose-300/80' }
};

const TARGETS_KEY = 'planner.targets';

function loadTargets(): string[] {
  try {
    const raw = JSON.parse(localStorage.getItem(TARGETS_KEY) ?? '[]');
    return Array.isArray(raw) ? raw.filter(x => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

const fmt = (n: number) => n.toLocaleString('en-US');

function untilText(iso: string, now: number): string {
  const ms = new Date(iso).getTime() - now;
  if (ms <= 0) return 'Ready';
  const m = Math.ceil(ms / 60_000);
  if (m < 60) return `${m}m`;
  const h = Math.floor(m / 60);
  if (h < 48) return `${h}h ${m % 60}m`;
  return `${Math.floor(h / 24)}d ${h % 24}h`;
}

function durationText(seconds: number): string {
  if (!seconds) return '—';
  const h = Math.round(seconds / 3600);
  return h >= 24 ? `${Math.round(h / 24)}d` : `${h}h`;
}

const Pic: React.FC<{ image?: string; name: string; size?: string; className?: string }> = ({ image, name, size = 'w-12 h-12', className = '' }) => {
  const [failed, setFailed] = useState(false);
  return (
    <div
      className={`relative rounded-xl overflow-hidden bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.07),rgba(255,255,255,0.015)_70%)] border border-white/[0.06] flex items-center justify-center shrink-0 p-1 ${size} ${className}`}
    >
      {image && !failed ? (
        <img src={`${IMG}${image}`} alt="" loading="lazy" draggable={false} onError={() => setFailed(true)} className="w-full h-full object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.5)]" />
      ) : (
        <span className="font-display font-semibold text-zinc-500 select-none text-sm">{name.charAt(0)}</span>
      )}
    </div>
  );
};

const StageChip: React.FC<{ stage: ItemStage }> = ({ stage }) => (
  <span className={`text-[10px] font-semibold px-1.5 py-0.5 rounded-full border whitespace-nowrap ${STAGE_META[stage].tone}`}>{STAGE_META[stage].label}</span>
);

const Bar: React.FC<{ value: number; tone?: string }> = ({ value, tone = 'bg-orokin/70' }) => (
  <div className="h-1.5 rounded-full bg-white/[0.06] overflow-hidden">
    <div className={`h-full rounded-full ${tone}`} style={{ width: `${Math.round(Math.max(0, Math.min(1, value)) * 100)}%` }} />
  </div>
);

const Chip: React.FC<{ active: boolean; onClick: () => void; children: React.ReactNode; title?: string }> = ({ active, onClick, children, title }) => (
  <button
    onClick={onClick}
    title={title}
    className={`text-xs px-2.5 py-1 rounded-full border transition-colors ${
      active ? 'bg-orokin/15 text-orokin-light border-orokin/40' : 'bg-white/[0.02] text-zinc-400 border-white/[0.08] hover:text-zinc-200 hover:border-white/20'
    }`}
  >
    {children}
  </button>
);

/** One drop source: where, the odds, and how many runs it usually takes. */
const SourceLine: React.FC<{ s: SourceRow }> = ({ s }) => {
  if (s.kind === 'tip' || s.kind === 'location') {
    return (
      <div className="flex items-start gap-2 text-[12px]">
        <MapIcon className={`w-3.5 h-3.5 mt-0.5 shrink-0 ${s.kind === 'tip' ? 'text-orokin/80' : 'text-zinc-500'}`} />
        <span className={s.kind === 'tip' ? 'text-zinc-200' : 'text-zinc-400'}>
          {s.kind === 'tip' && <span className="text-orokin-light font-semibold">Best: </span>}
          {s.where}
        </span>
      </div>
    );
  }
  const relic = s.kind === 'relic';
  return (
    <div className="flex items-center gap-2 text-[12px]">
      <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${relic ? ((s.relicsOwned ?? 0) > 0 ? 'bg-emerald-400' : s.vaulted ? 'bg-zinc-600' : 'bg-orokin/70') : 'bg-plat/70'}`} />
      <span className="text-zinc-200 truncate flex-1" title={s.where}>
        {relic ? `${s.where} relic` : s.where.replace('/', ' — ')}
        {relic && (s.relicsOwned ?? 0) > 0 && <span className="ml-1.5 text-emerald-300">you hold {s.relicsOwned}</span>}
        {relic && s.vaulted && <span className="ml-1.5 text-zinc-500">vaulted</span>}
      </span>
      <span className="text-zinc-400 tabular-numbers shrink-0" title="Chance per run (Intact for relics)">
        {s.chance}%{relic && s.radiant ? <span className="text-zinc-600"> · rad {s.radiant}%</span> : null}
      </span>
      <span className="text-zinc-500 tabular-numbers shrink-0 w-36 text-right whitespace-nowrap" title="Average runs for one drop · runs for a 90% chance">
        ~{s.avgRuns} run{s.avgRuns === 1 ? '' : 's'} <span className="text-zinc-600">· 90%: {s.runs90}</span>
      </span>
    </div>
  );
};

const Sources: React.FC<{ partId: string; data: RecipeData; vault: AlecaVault; limit?: number }> = ({ partId, data, vault, limit = 6 }) => {
  const [all, setAll] = useState(false);
  const rows = useMemo(() => sourcesFor(partId, data, vault.relics), [partId, data, vault.relics]);
  const tip = RESOURCE_TIPS[data.parts[partId]?.name ?? ''];
  if (!rows.length) {
    return <div className="text-[12px] text-zinc-500">Not in the game's drop tables — quest, vendor or event reward. Check the wiki.</div>;
  }
  const shown = all ? rows : rows.slice(0, limit);
  return (
    <div className="space-y-1">
      {shown.map((s, i) => (
        <SourceLine key={`${s.where}-${i}`} s={s} />
      ))}
      {tip?.perRun && <div className="text-[11px] text-zinc-500">Roughly {fmt(tip.perRun)} per ~10-minute run, no boosters.</div>}
      {tip?.note && <div className="text-[11px] text-zinc-500">{tip.note}</div>}
      {rows.length > limit && (
        <button onClick={() => setAll(!all)} className="text-[11px] text-plat hover:underline">
          {all ? 'Fewer' : `All ${rows.length} sources`}
        </button>
      )}
    </div>
  );
};

/** The recipe of one item: every piece, what is held, and where the rest drops. */
const ItemDetail: React.FC<{
  item: ItemPlan;
  data: RecipeData;
  vault: AlecaVault;
  starred: boolean;
  onStar: () => void;
  onClose: () => void;
  onPickPart: (id: string) => void;
}> = ({ item, data, vault, starred, onStar, onClose, onPickPart }) => {
  const [open, setOpen] = useState<string | null>(() => item.parts.find(p => p.state === 'missing' || p.state === 'short')?.id ?? null);
  useEffect(() => setOpen(item.parts.find(p => p.state === 'missing' || p.state === 'short')?.id ?? null), [item.id]);

  return (
    <div className="panel rounded-2xl p-5 space-y-4">
      <div className="flex items-start gap-4">
        <Pic image={item.image} name={item.name} size="w-24 h-24" />
        <div className="min-w-0 flex-1 space-y-1.5">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-display text-xl text-white tracking-wide">{item.name}</h3>
            <StageChip stage={item.stage} />
          </div>
          <div className="text-[12px] text-zinc-400 flex gap-3 flex-wrap">
            <span>{item.category}</span>
            {item.mr ? <span>MR {item.mr}</span> : null}
            {item.vaulted && <span className="text-zinc-500">Vaulted prime</span>}
            {item.credits > 0 && (
              <span className={item.creditsShort ? 'text-amber-300' : ''}>
                {fmt(item.credits)} cr{item.creditsShort ? ' (short)' : ''}
              </span>
            )}
            {item.buildTime > 0 && <span>{durationText(item.buildTime)} build</span>}
          </div>
          {item.xp > 0 || item.owned ? (
            <div className="space-y-1 pt-1">
              <div className="flex justify-between text-[11px] text-zinc-500">
                <span>
                  Rank {item.rank}/{item.maxRank}
                  {item.soldUnmastered && <span className="text-amber-300"> · sold before max — rebuild to finish</span>}
                </span>
                <span className="tabular-numbers">{Math.round((item.xp / item.xpNeed) * 100)}%</span>
              </div>
              <Bar value={item.xp / item.xpNeed} tone={item.stage === 'mastered' ? 'bg-emerald-400/70' : 'bg-amber-400/70'} />
            </div>
          ) : null}
        </div>
        <div className="flex flex-col gap-1.5 shrink-0">
          <button onClick={onClose} className="btn-ghost p-1.5" title="Close (Esc)">
            <X className="w-4 h-4" />
          </button>
          {item.parts.length > 0 && (
            <button onClick={onStar} className="btn-ghost p-1.5" title={starred ? 'Remove from farm route' : 'Add to farm route'}>
              <Star className={`w-4 h-4 ${starred ? 'fill-orokin text-orokin' : 'text-zinc-500'}`} />
            </button>
          )}
          {item.wiki && (
            <a href={item.wiki} target="_blank" rel="noreferrer" className="btn-ghost p-1.5" title="Open the wiki">
              <ExternalLink className="w-4 h-4 text-zinc-500" />
            </a>
          )}
        </div>
      </div>

      {item.readyAt && (
        <div className="text-[12px] text-plat flex items-center gap-1.5">
          <Clock className="w-3.5 h-3.5" /> In your foundry — {untilText(item.readyAt, Date.now()) === 'Ready' ? 'ready to claim' : `ready in ${untilText(item.readyAt, Date.now())}`}
        </div>
      )}

      {item.parts.length === 0 ? (
        <div className="text-[12px] text-zinc-500">No foundry recipe — this comes from a quest, vendor or the Market.</div>
      ) : (
        <div className="divide-y divide-white/[0.04] border-t border-white/[0.06]">
          {item.parts.map(p => {
            const isOpen = open === p.id;
            const part = data.parts[p.id];
            return (
              <div key={p.id} className="py-2.5">
                <button onClick={() => setOpen(isOpen ? null : p.id)} className="w-full flex items-center gap-3 text-left group">
                  <Pic image={p.image} name={p.name} size="w-11 h-11" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-zinc-100 truncate">{p.name}</div>
                    <div className="text-[11px] text-zinc-500">
                      {p.kind === 'resource' ? 'Resource' : p.kind === 'item' ? 'Consumes this item' : p.kind === 'blueprint' ? 'Blueprint' : 'Part'}
                      {p.blueprintHave ? ` · ${p.blueprintHave} blueprint${p.blueprintHave > 1 ? 's' : ''} held` : ''}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm tabular-numbers text-zinc-200">
                      {fmt(Math.min(p.have, 999_999))}
                      <span className="text-zinc-500"> / {fmt(p.need)}</span>
                    </div>
                    <div className={`text-[11px] ${PART_TONE[p.state].tone}`}>{PART_TONE[p.state].label}</div>
                  </div>
                  <ChevronRight className={`w-4 h-4 text-zinc-600 transition-transform ${isOpen ? 'rotate-90' : ''}`} />
                </button>
                {isOpen && (
                  <div className="pl-14 pt-2 space-y-2">
                    {p.state === 'craft' && <div className="text-[12px] text-orokin-light">You hold the blueprint — build this part in the foundry first.</div>}
                    {p.state === 'building' && <div className="text-[12px] text-plat">Building in your foundry now.</div>}
                    {p.state !== 'have' && p.state !== 'craft' && p.state !== 'building' && <Sources partId={p.id} data={data} vault={vault} />}
                    {p.state === 'have' && part?.kind !== 'resource' && <div className="text-[12px] text-zinc-500">In your inventory.</div>}
                    {part?.kind === 'resource' && p.state === 'have' && <Sources partId={p.id} data={data} vault={vault} limit={2} />}
                    {(part?.kind === 'resource' || part?.kind === 'part') && (
                      <button onClick={() => onPickPart(p.id)} className="text-[11px] text-plat hover:underline">
                        What else needs {p.name}?
                      </button>
                    )}
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
};

/** A resource or part: everything that uses it, and where to get it. */
const PartDetail: React.FC<{
  partId: string;
  data: RecipeData;
  vault: AlecaVault;
  plan: ReturnType<typeof buildPlan>;
  onPickItem: (id: string) => void;
  onClose: () => void;
}> = ({ partId, data, vault, plan, onPickItem, onClose }) => {
  const part = data.parts[partId];
  const uses = useMemo(() => usedBy(partId, plan), [partId, plan]);
  const held = part?.kind === 'blueprint' ? vault.holdings?.blueprints[partId] ?? 0 : vault.holdings?.items[partId] ?? 0;
  const open = uses.filter(u => NEEDS_FARMING.includes(u.stage));
  const needed = open.reduce((n, u) => n + u.need, 0);
  if (!part) return null;
  return (
    <div className="panel rounded-2xl p-5 space-y-4">
      <div className="flex items-start gap-4">
        <Pic image={part.image} name={part.name} size="w-20 h-20" />
        <div className="min-w-0 flex-1">
          <h3 className="font-display text-xl text-white tracking-wide">{part.name}</h3>
          <div className="text-[12px] text-zinc-400 mt-1 flex gap-3 flex-wrap">
            <span>You hold {fmt(held)}</span>
            {needed > 0 && (
              <span className={held >= needed ? 'text-emerald-300' : 'text-amber-300'}>
                {fmt(needed)} wanted by {open.length} unbuilt item{open.length === 1 ? '' : 's'}
              </span>
            )}
          </div>
        </div>
        <button onClick={onClose} className="btn-ghost p-1.5" title="Close (Esc)">
          <X className="w-4 h-4" />
        </button>
      </div>
      <div className="space-y-1.5">
        <div className="eyebrow text-zinc-500">Where to farm</div>
        <Sources partId={partId} data={data} vault={vault} limit={8} />
      </div>
      <div className="space-y-1.5">
        <div className="eyebrow text-zinc-500">Used by ({uses.length})</div>
        <div className="max-h-80 overflow-y-auto pr-1 divide-y divide-white/[0.04]">
          {uses.map(u => (
            <button key={u.itemId} onClick={() => onPickItem(u.itemId)} className="w-full flex items-center gap-2 py-1.5 text-left hover:bg-white/[0.02]">
              <span className="text-sm text-zinc-200 flex-1 truncate">{u.name}</span>
              <span className="text-[11px] text-zinc-500 tabular-numbers">×{fmt(u.need)}</span>
              <StageChip stage={u.stage} />
            </button>
          ))}
        </div>
      </div>
    </div>
  );
};

const ItemCard: React.FC<{ item: ItemPlan; selected: boolean; starred: boolean; onClick: () => void; onStar?: () => void }> = ({ item, selected, starred, onClick, onStar }) => {
  const missing = item.parts.filter(p => p.state === 'missing' || p.state === 'short');
  return (
    <div
      onClick={onClick}
      className={`cursor-pointer rounded-xl border p-3 flex gap-3 transition-colors ${selected ? 'border-orokin/50 bg-orokin/[0.06]' : 'border-white/[0.06] bg-white/[0.015] hover:border-white/15'}`}
    >
      <Pic image={item.image} name={item.name} size="w-16 h-16" />
      <div className="min-w-0 flex-1 space-y-1.5">
        <div className="flex items-center gap-1.5">
          <span className="text-sm font-semibold text-white truncate flex-1">{item.name}</span>
          {onStar && (
            <button
              onClick={e => {
                e.stopPropagation();
                onStar();
              }}
              title={starred ? 'Remove from farm route' : 'Add to farm route'}
            >
              <Star className={`w-3.5 h-3.5 ${starred ? 'fill-orokin text-orokin' : 'text-zinc-600 hover:text-zinc-300'}`} />
            </button>
          )}
        </div>
        <div className="flex items-center gap-1.5 flex-wrap">
          <StageChip stage={item.stage} />
          <span className="text-[10px] text-zinc-500">{item.category}</span>
          {item.soldUnmastered && <span className="text-[10px] text-amber-300">rank {item.rank} when sold</span>}
        </div>
        {item.stage === 'level' ? (
          <Bar value={item.xp / item.xpNeed} tone="bg-amber-400/70" />
        ) : item.parts.length ? (
          <>
            <Bar value={item.progress} tone={item.progress === 1 ? 'bg-emerald-400/70' : 'bg-orokin/70'} />
            {missing.length > 0 && (
              <div className="text-[11px] text-zinc-500 truncate" title={missing.map(p => p.name).join(', ')}>
                Needs {missing.map(p => (p.kind === 'resource' ? `${fmt(p.need - p.have)} ${p.name}` : p.name.replace(`${item.name} `, ''))).join(' · ')}
              </div>
            )}
          </>
        ) : null}
      </div>
    </div>
  );
};

const Stat: React.FC<{ label: string; value: number | string; tone?: string; onClick?: () => void }> = ({ label, value, tone = 'text-white', onClick }) => (
  <button onClick={onClick} disabled={!onClick} className="text-left min-w-0 disabled:cursor-default group">
    <div className="text-[10px] uppercase tracking-wider text-zinc-500 group-hover:text-zinc-300">{label}</div>
    <div className={`text-2xl font-bold tabular-numbers ${tone}`}>{value}</div>
  </button>
);

const Section: React.FC<{ title: string; icon: React.ComponentType<{ className?: string }>; hint?: string; children: React.ReactNode }> = ({ title, icon: Icon, hint, children }) => (
  <section className="space-y-2.5">
    <div className="flex items-baseline gap-2">
      <Icon className="w-4 h-4 text-zinc-500 self-center" />
      <h2 className="text-sm font-semibold text-white tracking-tight">{title}</h2>
      {hint && <span className="text-[11px] text-zinc-500">{hint}</span>}
    </div>
    {children}
  </section>
);

const STOP_LABEL: Record<FarmStop['kind'], string> = {
  best: 'Best node',
  planet: 'Planet',
  node: 'Mission node',
  relic: 'Relic',
  other: 'Source',
  market: 'Market',
  foundry: 'Build first'
};

export const PlannerView: React.FC = () => {
  const { aleca, isAlecaLoading, refreshAleca } = useStore();
  const vault = aleca?.vault;
  const [data, setData] = useState<RecipeData | null>(null);
  const [mode, setMode] = useState<Mode>('now');
  const [selected, setSelected] = useState<{ kind: 'item' | 'part'; id: string } | null>(null);
  const [targets, setTargets] = useState<string[]>(loadTargets);
  const [query, setQuery] = useState('');
  const [category, setCategory] = useState<string>('All');
  const [stageFilter, setStageFilter] = useState<'started' | 'all' | 'not-started' | 'sold'>('started');
  const [now, setNow] = useState(Date.now());

  // 1.3 MB of recipes: loaded on first visit rather than with the app.
  useEffect(() => {
    import('../../electron/data/recipes.json').then(m => setData((m.default ?? m) as unknown as RecipeData));
  }, []);
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(t);
  }, []);
  useEffect(() => localStorage.setItem(TARGETS_KEY, JSON.stringify(targets)), [targets]);

  // 1-4 switch modes, Esc closes the detail panel.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName))) return;
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const idx = Number(e.key) - 1;
      if (idx >= 0 && idx < MODES.length) setMode(MODES[idx].id);
      if (e.key === 'Escape') setSelected(null);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const plan = useMemo(
    () => (data && vault ? buildPlan(data, vault.holdings, { credits: vault.credits, now: new Date(now), gear: vault.gear }) : null),
    [data, vault, now]
  );
  const byId = useMemo(() => new Map(plan?.items.map(i => [i.id, i]) ?? []), [plan]);

  const toggleTarget = (id: string) => setTargets(t => (t.includes(id) ? t.filter(x => x !== id) : [...t, id]));

  if (!vault) {
    return (
      <div className="p-8 rounded-2xl panel text-center space-y-3">
        <Hammer className="w-10 h-10 mx-auto text-orokin/70" />
        <h2 className="font-display text-xl text-white">Foundry Planner</h2>
        <p className="text-sm text-zinc-400 max-w-xl mx-auto">The planner reads your inventory from AlecaFrame. Start AlecaFrame and Warframe once, then refresh.</p>
        <button onClick={refreshAleca} disabled={isAlecaLoading} className="btn-primary px-4 py-2 text-sm inline-flex items-center gap-2">
          <RefreshCw className={`w-4 h-4 ${isAlecaLoading ? 'animate-spin' : ''}`} /> Read vault
        </button>
      </div>
    );
  }
  if (!data || !plan) {
    return <div className="p-8 rounded-2xl panel text-center text-sm text-zinc-500">Loading recipes…</div>;
  }

  const stages = (s: ItemStage[]) => plan.items.filter(i => s.includes(i.stage));
  const toLevel = stages(['level']).sort((a, b) => b.xp / b.xpNeed - a.xp / a.xpNeed);
  const buildNow = stages(['claim', 'buildable', 'craft-parts']).sort((a, b) => STAGE_ORDER[a.stage] - STAGE_ORDER[b.stage] || a.name.localeCompare(b.name));
  const started = stages(['partial']);
  const masterable = plan.items.filter(i => i.parts.length || i.owned);
  const mastered = masterable.filter(i => i.stage === 'mastered').length;
  const readyCount = plan.foundry.filter(f => f.ready).length;
  const categories = ['All', ...[...new Set(plan.items.filter(i => i.parts.length).map(i => i.category))].sort()];

  const selectedItem = selected?.kind === 'item' ? byId.get(selected.id) : undefined;
  const pickItem = (id: string) => setSelected({ kind: 'item', id });
  const pickPart = (id: string) => setSelected({ kind: 'part', id });

  const planList = plan.items
    .filter(i => i.parts.length > 0 && NEEDS_FARMING.includes(i.stage))
    .filter(i =>
      stageFilter === 'all'
        ? true
        : stageFilter === 'started'
          ? i.stage !== 'missing'
          : stageFilter === 'sold'
            ? i.soldUnmastered
            : i.stage === 'missing'
    )
    .filter(i => category === 'All' || i.category === category)
    .filter(i => !query || i.name.toLowerCase().includes(query.toLowerCase()))
    .sort((a, b) => a.missingCount - b.missingCount || b.progress - a.progress || a.name.localeCompare(b.name));

  const detail = selectedItem ? (
    <ItemDetail
      item={selectedItem}
      data={data}
      vault={vault}
      starred={targets.includes(selectedItem.id)}
      onStar={() => toggleTarget(selectedItem.id)}
      onClose={() => setSelected(null)}
      onPickPart={pickPart}
    />
  ) : selected?.kind === 'part' ? (
    <PartDetail partId={selected.id} data={data} vault={vault} plan={plan} onPickItem={pickItem} onClose={() => setSelected(null)} />
  ) : null;

  return (
    <div className="space-y-5 stagger">
      {/* Header */}
      <div className="p-5 rounded-2xl panel space-y-4">
        <div className="flex items-start justify-between gap-4 flex-wrap">
          <div>
            <div className="flex items-center gap-2">
              <Hammer className="w-5 h-5 text-orokin" />
              <span className="font-display text-xl text-white tracking-wide">Foundry Planner</span>
              <span className="chip text-[10px]">MR {vault.masteryRank}</span>
            </div>
            <p className="text-xs text-zinc-400 mt-1 max-w-2xl">
              Every recipe traced to its parts and resources, against what you hold — and where to farm the rest, with the odds and the usual number of runs.
            </p>
          </div>
          <div className="flex gap-1.5">
            {MODES.map((m, i) => (
              <button
                key={m.id}
                onClick={() => setMode(m.id)}
                title={`${m.hint} (${i + 1})`}
                className={`text-xs px-3 py-1.5 rounded-lg border inline-flex items-center gap-1.5 transition-colors ${
                  mode === m.id ? 'bg-orokin/15 text-orokin-light border-orokin/40' : 'text-zinc-400 border-white/[0.08] hover:text-zinc-200'
                }`}
              >
                <m.icon className="w-3.5 h-3.5 opacity-70" />
                {m.label}
                {m.id === 'route' && targets.length > 0 && <span className="text-[10px] text-orokin">{targets.length}</span>}
              </button>
            ))}
          </div>
        </div>
        <div className="grid grid-cols-3 md:grid-cols-6 gap-4">
          <Stat label="In foundry" value={plan.foundry.length} tone="text-plat" onClick={() => setMode('now')} />
          <Stat label="Ready to claim" value={readyCount} tone={readyCount ? 'text-emerald-300' : 'text-zinc-500'} onClick={() => setMode('now')} />
          <Stat label="To level" value={toLevel.length} tone="text-amber-300" onClick={() => setMode('now')} />
          <Stat label="Build now" value={buildNow.length} tone="text-emerald-300" onClick={() => setMode('now')} />
          <Stat label="Started" value={started.length} onClick={() => { setMode('plan'); setStageFilter('started'); }} />
          <Stat label="Mastered" value={`${mastered}/${masterable.length}`} tone="text-zinc-300" />
        </div>
        {!vault.holdings && (
          <div className="text-[12px] text-amber-300 flex items-center gap-1.5">
            <CircleAlert className="w-4 h-4" /> This vault was read by an older version — refresh it to see blueprints, parts and the foundry.
          </div>
        )}
      </div>

      <div className={`grid gap-5 ${detail ? 'xl:grid-cols-[minmax(0,1fr)_460px]' : ''}`}>
        <div className="space-y-6 min-w-0">
          {mode === 'now' && (
            <>
              <Section title="In your foundry" icon={Clock} hint={plan.foundry.length ? `${readyCount} ready` : undefined}>
                {plan.foundry.length === 0 ? (
                  <div className="text-[12px] text-zinc-500">Nothing building.</div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {plan.foundry.map((f, i) => {
                      const it = f.itemId ? byId.get(f.itemId) : undefined;
                      return (
                        <div
                          key={`${f.blueprint}-${i}`}
                          onClick={it ? () => pickItem(it.id) : undefined}
                          className={`rounded-xl border p-3 flex items-center gap-3 ${f.ready ? 'border-emerald-500/30 bg-emerald-500/[0.05]' : 'border-white/[0.06] bg-white/[0.015]'} ${it ? 'cursor-pointer hover:border-white/20' : ''}`}
                        >
                          <Pic image={it?.image ?? data.parts[data.blueprints[f.blueprint] ?? '']?.image} name={f.name} size="w-12 h-12" />
                          <div className="min-w-0 flex-1">
                            <div className="text-sm text-white truncate">{f.name}</div>
                            <div className="text-[11px] text-zinc-500">{it ? (it.xp >= it.xpNeed ? 'already mastered' : 'new mastery') : f.builds ? 'part' : 'resource or gear'}</div>
                          </div>
                          <div className={`text-sm font-semibold tabular-numbers ${f.ready ? 'text-emerald-300' : 'text-plat'}`}>{untilText(f.readyAt, now)}</div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </Section>

              <Section title="Level for mastery" icon={TrendingUp} hint="owned, not yet max rank">
                {toLevel.length === 0 ? (
                  <div className="text-[12px] text-zinc-500">Everything you own is maxed.</div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {toLevel.map(i => (
                      <ItemCard key={i.id} item={i} selected={selected?.id === i.id} starred={false} onClick={() => pickItem(i.id)} />
                    ))}
                  </div>
                )}
              </Section>

              <Section title="Build today" icon={CheckCircle2} hint="claim, build, or craft the parts you hold">
                {buildNow.length === 0 ? (
                  <div className="text-[12px] text-zinc-500">Nothing is complete yet — see the build plan for what is closest.</div>
                ) : (
                  <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                    {buildNow.map(i => (
                      <ItemCard key={i.id} item={i} selected={selected?.id === i.id} starred={targets.includes(i.id)} onClick={() => pickItem(i.id)} onStar={() => toggleTarget(i.id)} />
                    ))}
                  </div>
                )}
              </Section>

              <Section title="One piece away" icon={Boxes} hint="started items missing a single part or resource">
                <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                  {started
                    .filter(i => i.missingCount === 1)
                    .slice(0, 12)
                    .map(i => (
                      <ItemCard key={i.id} item={i} selected={selected?.id === i.id} starred={targets.includes(i.id)} onClick={() => pickItem(i.id)} onStar={() => toggleTarget(i.id)} />
                    ))}
                </div>
              </Section>
            </>
          )}

          {mode === 'plan' && (
            <Section title="Build plan" icon={Boxes} hint={`${planList.length} items · closest first · star to add to the farm route`}>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
                  <input
                    value={query}
                    onChange={e => setQuery(e.target.value)}
                    placeholder="Find an item"
                    className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white/[0.03] border border-white/[0.08] text-zinc-200 focus:outline-none focus:border-orokin/40 w-48"
                  />
                </div>
                {(['started', 'not-started', 'sold', 'all'] as const).map(s => (
                  <Chip key={s} active={stageFilter === s} onClick={() => setStageFilter(s)}>
                    {s === 'started' ? 'Started' : s === 'not-started' ? 'Not started' : s === 'sold' ? 'Sold before max' : 'All unbuilt'}
                  </Chip>
                ))}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {categories.map(c => (
                  <Chip key={c} active={category === c} onClick={() => setCategory(c)}>
                    {c}
                  </Chip>
                ))}
              </div>
              <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {planList.slice(0, 150).map(i => (
                  <ItemCard key={i.id} item={i} selected={selected?.id === i.id} starred={targets.includes(i.id)} onClick={() => pickItem(i.id)} onStar={() => toggleTarget(i.id)} />
                ))}
              </div>
              {planList.length > 150 && <div className="text-[12px] text-zinc-500">Showing the closest 150 — filter to see more.</div>}
            </Section>
          )}

          {mode === 'resources' && <ResourcesMode plan={plan} data={data} vault={vault} selectedId={selected?.kind === 'part' ? selected.id : undefined} onPick={pickPart} />}

          {mode === 'route' && (
            <RouteMode
              targets={targets.map(id => byId.get(id)).filter((i): i is ItemPlan => Boolean(i))}
              suggestions={started.filter(i => i.missingCount <= 2).slice(0, 8)}
              plan={plan}
              data={data}
              vault={vault}
              onPickItem={pickItem}
              onPickPart={pickPart}
              onToggle={toggleTarget}
              onClear={() => setTargets([])}
            />
          )}
        </div>
        {detail && <div className="xl:sticky xl:top-4 self-start min-w-0">{detail}</div>}
      </div>
    </div>
  );
};

/** Resources and parts wanted by unbuilt items: held vs wanted, and where they come from. */
const ResourcesMode: React.FC<{
  plan: ReturnType<typeof buildPlan>;
  data: RecipeData;
  vault: AlecaVault;
  selectedId?: string;
  onPick: (id: string) => void;
}> = ({ plan, data, vault, selectedId, onPick }) => {
  const [kind, setKind] = useState<'resource' | 'part'>('resource');
  const [onlyShort, setOnlyShort] = useState(true);
  const [scope, setScope] = useState<'started' | 'all'>('started');
  const [query, setQuery] = useState('');

  const rows = useMemo(() => {
    const agg = new Map<string, { id: string; need: number; items: number }>();
    for (const item of plan.items) {
      if (!NEEDS_FARMING.includes(item.stage)) continue;
      if (scope === 'started' && item.stage === 'missing') continue;
      for (const p of item.parts) {
        const part = data.parts[p.id];
        if (!part) continue;
        if (kind === 'resource' ? part.kind !== 'resource' : part.kind === 'resource' || part.kind === 'item') continue;
        const row = agg.get(p.id) ?? { id: p.id, need: 0, items: 0 };
        row.need += p.need;
        row.items += 1;
        agg.set(p.id, row);
      }
    }
    return [...agg.values()]
      .map(r => {
        const part = data.parts[r.id];
        const held = part.kind === 'blueprint' ? vault.holdings?.blueprints[r.id] ?? 0 : vault.holdings?.items[r.id] ?? 0;
        return { ...r, part, held, short: Math.max(0, r.need - held) };
      })
      .filter(r => !onlyShort || r.short > 0)
      .filter(r => !query || r.part.name.toLowerCase().includes(query.toLowerCase()))
      .sort((a, b) => b.items - a.items || b.short - a.short);
  }, [plan, data, vault, kind, onlyShort, query, scope]);

  return (
    <Section title="Resources & parts" icon={Gem} hint="what your unbuilt items want, against what you hold — click one for every item that uses it">
      <div className="flex flex-wrap items-center gap-2">
        <Chip active={kind === 'resource'} onClick={() => setKind('resource')}>Resources</Chip>
        <Chip active={kind === 'part'} onClick={() => setKind('part')}>Parts & blueprints</Chip>
        <span className="w-px h-4 bg-white/10" />
        <Chip active={scope === 'started'} onClick={() => setScope('started')} title="Items you hold a blueprint or part for">For started items</Chip>
        <Chip active={scope === 'all'} onClick={() => setScope('all')} title="Every unbuilt, unmastered item">For everything unbuilt</Chip>
        <span className="w-px h-4 bg-white/10" />
        <Chip active={onlyShort} onClick={() => setOnlyShort(!onlyShort)}>Only what I lack</Chip>
        <div className="relative">
          <Search className="w-3.5 h-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-zinc-500" />
          <input
            value={query}
            onChange={e => setQuery(e.target.value)}
            placeholder="Find"
            className="pl-8 pr-3 py-1.5 text-xs rounded-lg bg-white/[0.03] border border-white/[0.08] text-zinc-200 focus:outline-none focus:border-orokin/40 w-40"
          />
        </div>
      </div>
      <div className="rounded-xl border border-white/[0.06] divide-y divide-white/[0.04]">
        {rows.slice(0, 200).map(r => {
          const tip = RESOURCE_TIPS[r.part.name];
          const where = tip?.best ?? r.part.location ?? r.part.drops?.[0]?.where.replace('/', ' — ') ?? tip?.note;
          return (
            <button
              key={r.id}
              onClick={() => onPick(r.id)}
              className={`w-full flex items-center gap-3 px-3 py-2 text-left transition-colors ${selectedId === r.id ? 'bg-orokin/[0.06]' : 'hover:bg-white/[0.02]'}`}
            >
              <Pic image={r.part.image} name={r.part.name} size="w-10 h-10" />
              <div className="min-w-0 flex-1">
                <div className="text-sm text-zinc-100 truncate">{r.part.name}</div>
                <div className="text-[11px] text-zinc-500 truncate">{where ?? 'No drop data'}</div>
              </div>
              <div className="text-right shrink-0 w-40">
                <div className="text-sm tabular-numbers">
                  <span className={r.short ? 'text-amber-300' : 'text-emerald-300'}>{fmt(r.held)}</span>
                  <span className="text-zinc-500"> / {fmt(r.need)}</span>
                </div>
                <div className="text-[11px] text-zinc-500">
                  for {r.items} item{r.items === 1 ? '' : 's'}
                  {r.short > 0 && tip?.perRun ? ` · ~${Math.ceil(r.short / tip.perRun)} runs` : ''}
                </div>
              </div>
            </button>
          );
        })}
        {rows.length === 0 && <div className="px-3 py-4 text-[12px] text-zinc-500">Nothing missing here.</div>}
      </div>
    </Section>
  );
};

/** Starred items' combined shortfall, grouped by the place that covers the most of it. */
const RouteMode: React.FC<{
  targets: ItemPlan[];
  suggestions: ItemPlan[];
  plan: ReturnType<typeof buildPlan>;
  data: RecipeData;
  vault: AlecaVault;
  onPickItem: (id: string) => void;
  onPickPart: (id: string) => void;
  onToggle: (id: string) => void;
  onClear: () => void;
}> = ({ targets, suggestions, data, vault, onPickItem, onPickPart, onToggle, onClear }) => {
  const route = useMemo(() => farmRoute(targets, data, vault.holdings, vault.relics), [targets, data, vault]);

  return (
    <div className="space-y-6">
      <Section title="Farm route" icon={MapIcon} hint="star items anywhere in the planner to plan them together">
        <div className="flex flex-wrap gap-2 items-center">
          {targets.map(t => (
            <span key={t.id} className="inline-flex items-center gap-1.5 text-xs pl-1 pr-2 py-1 rounded-full bg-orokin/10 border border-orokin/30 text-orokin-light">
              <Pic image={t.image} name={t.name} size="w-5 h-5" className="!p-0 !rounded-full" />
              <button onClick={() => onPickItem(t.id)} className="hover:underline">{t.name}</button>
              <button onClick={() => onToggle(t.id)} title="Remove">
                <X className="w-3 h-3" />
              </button>
            </span>
          ))}
          {targets.length > 0 && (
            <button onClick={onClear} className="text-[11px] text-zinc-500 hover:text-zinc-300">Clear</button>
          )}
        </div>
        {targets.length === 0 && (
          <div className="space-y-2">
            <div className="text-[12px] text-zinc-500">No starred items yet. Closest to done:</div>
            <div className="flex flex-wrap gap-1.5">
              {suggestions.map(s => (
                <Chip key={s.id} active={false} onClick={() => onToggle(s.id)}>+ {s.name}</Chip>
              ))}
            </div>
          </div>
        )}
      </Section>

      {targets.length > 0 && (
        <>
          <Section title="Stops" icon={MapIcon} hint="the place that fills the most gaps first">
            {route.stops.length === 0 ? (
              <div className="text-[12px] text-emerald-300">You hold everything these need — build them.</div>
            ) : (
              <div className="grid md:grid-cols-2 gap-2.5">
                {route.stops.slice(0, 16).map(s => (
                  <div key={`${s.kind}:${s.place}`} className="rounded-xl border border-white/[0.06] bg-white/[0.015] p-3 space-y-2">
                    <div className="flex items-baseline gap-2">
                      {s.kind === 'best' && <Star className="w-3.5 h-3.5 text-orokin self-center fill-orokin/40" />}
                      <span className="text-sm font-semibold text-white flex-1 truncate">
                        {s.kind === 'relic' ? `${s.place} relic` : s.place}
                      </span>
                      <span className="text-[10px] uppercase tracking-wider text-zinc-500">{STOP_LABEL[s.kind]}</span>
                    </div>
                    {s.kind === 'relic' && (
                      <div className={`text-[11px] ${(s.relicsOwned ?? 0) > 0 ? 'text-emerald-300' : s.vaulted ? 'text-zinc-500' : 'text-zinc-400'}`}>
                        {(s.relicsOwned ?? 0) > 0 ? `You hold ${s.relicsOwned} — crack them` : s.vaulted ? 'Vaulted — trade for it' : 'Farm the relic from fissures'}
                      </div>
                    )}
                    <div className="space-y-1">
                      {s.needs.map(n => (
                        <button key={n.partId} onClick={() => onPickPart(n.partId)} className="w-full flex items-center gap-2 text-left text-[12px] hover:text-white">
                          <Pic image={n.image} name={n.name} size="w-6 h-6" className="!p-0.5 !rounded-md" />
                          <span className="text-zinc-300 flex-1 truncate">{n.name}</span>
                          <span className="text-amber-300 tabular-numbers">{n.kind === 'resource' ? `−${fmt(n.short)}` : `×${n.short}`}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Section>

          <Section title="Shortfall" icon={Boxes} hint="netted once across all starred items">
            <div className="rounded-xl border border-white/[0.06] divide-y divide-white/[0.04]">
              {route.shortfalls.map(s => (
                <button key={s.partId} onClick={() => onPickPart(s.partId)} className="w-full flex items-center gap-3 px-3 py-2 text-left hover:bg-white/[0.02]">
                  <Pic image={s.image} name={s.name} size="w-10 h-10" />
                  <div className="min-w-0 flex-1">
                    <div className="text-sm text-zinc-100 truncate">{s.name}</div>
                    <div className="text-[11px] text-zinc-500 truncate">for {s.forItems.join(', ')}</div>
                  </div>
                  <div className="text-right shrink-0">
                    <div className="text-sm tabular-numbers">
                      <span className="text-amber-300">{fmt(s.have)}</span>
                      <span className="text-zinc-500"> / {fmt(s.need)}</span>
                    </div>
                    {s.runs !== undefined && Number.isFinite(s.runs) && (
                      <div className="text-[11px] text-zinc-500">~{fmt(s.runs)} run{s.runs === 1 ? '' : 's'}{s.kind !== 'resource' ? ' (90%)' : ''}</div>
                    )}
                  </div>
                </button>
              ))}
            </div>
            {route.unknown.length > 0 && (
              <div className="text-[12px] text-zinc-500">
                No drop data for {route.unknown.map(u => u.name).join(', ')} — quest, vendor or event rewards.
              </div>
            )}
          </Section>
        </>
      )}
    </div>
  );
};
