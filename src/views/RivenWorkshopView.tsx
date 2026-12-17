import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useStore, type RivenReadResponse } from '../store/useStore';
import {
  Clipboard,
  Copy,
  Search,
  X,
  Minus,
  Plus,
  RotateCcw,
  Loader2,
  AlertTriangle,
  ImageDown,
  ChevronDown,
  Sparkles
} from 'lucide-react';
import { ItemThumbnail, PlatinumIcon } from '../components/WarframeIcons';
import { wildSearch } from '../lib/search';
import {
  RIVEN_STAT_BY_KEY,
  RIVEN_CLASS_LABEL,
  RIVEN_POLARITIES,
  RIVEN_DEMAND,
  statsForClass,
  statLabel,
  statRange,
  buffQuality,
  curseRating,
  gradeRiven,
  dispoDots,
  type RivenClass,
  type RivenWeapon,
  type RivenStatDef,
  type DERivenPrice,
  type StatQuality,
  type CurseRating
} from '@shared/riven';
import type { RivenEvaluation, RivenStat } from '@shared/types';

type Layout = '2-0' | '2-1' | '3-0' | '3-1';
interface Slot { key: string; value?: number }
interface Draft {
  weaponName: string | null;
  layout: Layout;
  buffs: (Slot | null)[];
  curse: Slot | null;
  masteryRank: number;
  rerolls: number;
  polarity: string;
  rivenTitle?: string;
}
type Market = { rerolled: DERivenPrice | null; unrolled: DERivenPrice | null };

const EMPTY: Draft = { weaponName: null, layout: '3-1', buffs: [null, null, null], curse: null, masteryRank: 8, rerolls: 0, polarity: 'Madurai' };
const LAYOUTS: { id: Layout; label: string; hint: string }[] = [
  { id: '2-0', label: '2 buffs', hint: 'Two positives, no curse' },
  { id: '2-1', label: '2 + curse', hint: 'Strongest buffs (×1.24)' },
  { id: '3-0', label: '3 buffs', hint: 'Three positives, no curse' },
  { id: '3-1', label: '3 + curse', hint: 'Most common god-roll shape' }
];
const CLASSES: (RivenClass | 'all')[] = ['all', 'rifle', 'shotgun', 'pistol', 'melee', 'archgun'];
const GROUPS: { id: RivenStatDef['group']; label: string }[] = [
  { id: 'damage', label: 'Damage' },
  { id: 'element', label: 'Elements' },
  { id: 'physical', label: 'Physical' },
  { id: 'faction', label: 'Faction' },
  { id: 'utility', label: 'Utility' },
  { id: 'combo', label: 'Melee' }
];

// Survives tab switches (views remount per tab).
let savedDraft: Draft = EMPTY;
let weaponCache: RivenWeapon[] | null = null;

const QUALITY_STYLE: Record<StatQuality, string> = {
  core: 'text-amber-200 border-amber-300/30 bg-amber-300/[0.07]',
  good: 'text-sky-200 border-sky-300/25 bg-sky-300/[0.06]',
  filler: 'text-zinc-300 border-white/10 bg-white/[0.03]',
  junk: 'text-zinc-500 border-white/[0.06] bg-transparent'
};
const CURSE_STYLE: Record<CurseRating, string> = {
  harmless: 'text-emerald-300 border-emerald-400/30 bg-emerald-400/[0.07]',
  minor: 'text-amber-300 border-amber-400/25 bg-amber-400/[0.06]',
  harmful: 'text-rose-300 border-rose-400/30 bg-rose-400/[0.07]'
};
const GRADE_STYLE: Record<RivenEvaluation['rollGrade'], { text: string; ring: string }> = {
  'S+': { text: 'text-fuchsia-300', ring: '#e879f9' },
  S: { text: 'text-amber-200', ring: '#e7c77a' },
  A: { text: 'text-emerald-300', ring: '#6ee7b7' },
  B: { text: 'text-sky-300', ring: '#7dd3fc' },
  C: { text: 'text-zinc-300', ring: '#aab1c3' },
  Trash: { text: 'text-rose-300', ring: '#fda4af' }
};
const VERDICT_LABEL: Record<RivenEvaluation['verdict'], { label: string; style: string }> = {
  KEEP_AND_SELL: { label: 'Keep & sell', style: 'text-emerald-300 bg-emerald-400/10 border-emerald-400/25' },
  USE_IN_BUILD: { label: 'Use in build', style: 'text-sky-300 bg-sky-400/10 border-sky-400/25' },
  REROLL: { label: 'Reroll', style: 'text-rose-300 bg-rose-400/10 border-rose-400/25' }
};

const fmt = (n: number) => (Math.abs(n) >= 100 ? n.toFixed(1) : n.toFixed(n % 1 ? 1 : 0)).replace(/\.0$/, '');
const unitOf = (key: string) => RIVEN_STAT_BY_KEY.get(key)?.unit ?? '%';

function toBase64(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(file);
  });
}

export const RivenWorkshopView: React.FC = () => {
  const pushToast = useStore(s => s.pushToast);
  const [weapons, setWeapons] = useState<RivenWeapon[]>(weaponCache ?? []);
  const [draft, setDraftState] = useState<Draft>(savedDraft);
  const [market, setMarket] = useState<Market | null>(null);
  const [pickerOpen, setPickerOpen] = useState(!savedDraft.weaponName);
  const [reading, setReading] = useState(false);
  const [lastRead, setLastRead] = useState<{ source: 'image' | 'text'; unread: string[]; misses: string[]; notes: string[] } | null>(null);

  const setDraft = useCallback((update: Partial<Draft> | ((d: Draft) => Draft)) => {
    setDraftState(prev => {
      const next = typeof update === 'function' ? update(prev) : { ...prev, ...update };
      savedDraft = next;
      return next;
    });
  }, []);

  useEffect(() => {
    if (weaponCache || !window.electronAPI) return;
    window.electronAPI.getRivenWeapons().then(list => {
      weaponCache = list;
      setWeapons(list);
    });
  }, []);

  const weapon = useMemo(() => weapons.find(w => w.name === draft.weaponName) ?? null, [weapons, draft.weaponName]);

  useEffect(() => {
    setMarket(null);
    if (!weapon || !window.electronAPI) return;
    let live = true;
    window.electronAPI.getRivenMarket(weapon.name).then(m => live && setMarket(m)).catch(() => undefined);
    return () => { live = false; };
  }, [weapon?.name]);

  const buffCount = draft.layout.startsWith('3') ? 3 : 2;
  const hasCurse = draft.layout.endsWith('1');
  const cls: RivenClass = weapon?.rivenClass ?? 'rifle';
  const activeBuffs = draft.buffs.slice(0, buffCount);

  const evaluation = useMemo(() => {
    if (!weapon) return null;
    const positives = activeBuffs.filter((s): s is Slot => Boolean(s));
    if (!positives.length) return null;
    return gradeRiven({
      weaponName: weapon.name,
      rivenClass: weapon.rivenClass,
      dispo: weapon.dispo,
      rivenTitle: draft.rivenTitle,
      positives,
      negative: hasCurse ? draft.curse : null,
      rerolls: draft.rerolls,
      masteryRank: draft.masteryRank,
      polarity: draft.polarity,
      market: market ?? undefined
    });
  }, [weapon, draft, market, buffCount, hasCurse]);

  // ---- Reading a riven from the clipboard / a dropped image / pasted text ----
  const applyRead = useCallback((res: RivenReadResponse) => {
    if (!res.success || !res.parsed) {
      pushToast({ kind: 'error', title: 'Could not read a riven', detail: res.message });
      return;
    }
    const p = res.parsed;
    const found = weapons.find(w => w.name === p.weaponName) ??
      (p.weaponName && p.weaponName !== 'Unknown Weapon' ? wildSearch(weapons, p.weaponName, w => w.name, 1)[0] : undefined);
    const pos = (p.positiveStats ?? []).filter(s => s.key && RIVEN_STAT_BY_KEY.has(s.key)).slice(0, 3);
    const neg = p.negativeStat?.key && RIVEN_STAT_BY_KEY.has(p.negativeStat.key) ? p.negativeStat : undefined;
    const misses: string[] = [];
    if (!found) misses.push('weapon');
    if (!pos.length) misses.push('stats');

    if (!found && !pos.length) {
      pushToast({ kind: 'error', title: 'No riven found', detail: res.source === 'image' ? 'Open the riven so its card fills most of the screenshot, then paste again.' : 'The text did not contain riven stats.' });
      return;
    }
    const slots = pos.map(s => ({ key: s.key!, value: Math.abs(s.value) }));
    setDraft(d => ({
      ...d,
      weaponName: found?.name ?? d.weaponName,
      layout: `${Math.max(2, slots.length)}-${neg ? 1 : 0}` as Layout,
      buffs: slots.length ? [slots[0] ?? null, slots[1] ?? null, slots[2] ?? null] : d.buffs,
      curse: neg ? { key: neg.key!, value: Math.abs(neg.value) } : slots.length ? null : d.curse,
      masteryRank: p.masteryRank ?? d.masteryRank,
      rerolls: p.rerolls ?? d.rerolls,
      polarity: p.polarity ?? d.polarity,
      rivenTitle: p.rivenTitle && p.rivenTitle !== 'Riven Mod' ? p.rivenTitle : undefined
    }));
    if (found) setPickerOpen(false);
    const notes: string[] = [];
    if (p.unranked) notes.push('The card showed rank-0 values — scaled ×9 to max rank.');
    if (p.rescaledFrom && found) notes.push(`This riven was captured before the disposition update (${p.rescaledFrom}× → ${found.dispo}×). Values are rescaled to what it shows in game today.`);
    if (res.others?.length) notes.push(`Also on screen: ${res.others.join(', ')}. Showing the focused card.`);
    if (res.source === 'image' && !p.mrFound && pos.length) notes.push("Couldn't read the MR / reroll row — set them below.");
    setLastRead({ source: res.source ?? 'text', unread: p.unreadLines?.slice(0, 6) ?? [], misses, notes });
    pushToast({
      kind: misses.length ? 'info' : 'success',
      title: misses.length ? `Read the riven — pick the ${misses.join(' and ')}` : `Read ${found?.name} riven`,
      detail: `${slots.length} buff${slots.length === 1 ? '' : 's'}${neg ? ' + curse' : ''}. Adjust anything that looks off.`
    });
  }, [weapons, pushToast, setDraft]);

  const read = useCallback(async (run: () => Promise<RivenReadResponse>) => {
    if (!window.electronAPI || reading) return;
    setReading(true);
    try {
      applyRead(await run());
    } catch (err) {
      pushToast({ kind: 'error', title: 'Riven OCR failed', detail: String((err as Error)?.message ?? err) });
    } finally {
      setReading(false);
    }
  }, [applyRead, reading, pushToast]);

  const pasteClipboard = useCallback(() => read(() => window.electronAPI!.parseRivenClipboard()), [read]);

  // App routes Ctrl+V and dropped images here while this tab is open.
  useEffect(() => {
    const onInput = (e: Event) => {
      const { file, text } = (e as CustomEvent<{ file?: File; text?: string }>).detail ?? {};
      if (file) read(async () => window.electronAPI!.parseRivenImage(await toBase64(file)));
      else if (text?.trim()) read(() => window.electronAPI!.parseRivenText(text));
      else pasteClipboard();
    };
    window.addEventListener('riven:input', onInput);
    return () => window.removeEventListener('riven:input', onInput);
  }, [read, pasteClipboard]);

  const copyWts = useCallback(async () => {
    if (!evaluation || !weapon) return;
    const stats = [...evaluation.positiveStats, ...(evaluation.negativeStat ? [evaluation.negativeStat] : [])]
      .map(s => `${s.isNegative !== Boolean(RIVEN_STAT_BY_KEY.get(s.key!)?.inverted) ? '-' : '+'}${fmt(Math.abs(s.value))}${unitOf(s.key!)} ${RIVEN_STAT_BY_KEY.get(s.key!)?.short ?? s.stat}`)
      .join(' ');
    const text = `WTS [${weapon.rivenFamily} ${draft.rivenTitle ?? 'Riven'}] ${stats} | MR${draft.masteryRank} | ${draft.rerolls} rolls | ${evaluation.estimatedPlat.avg}p`;
    try {
      await navigator.clipboard.writeText(text);
      pushToast({ kind: 'success', title: 'Copied sell message', detail: text });
    } catch {
      pushToast({ kind: 'error', title: 'Clipboard unavailable', detail: text }, 6000);
    }
  }, [evaluation, weapon, draft, pushToast]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copyWts();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [copyWts]);

  const setBuff = (i: number, slot: Slot | null) =>
    setDraft(d => ({ ...d, buffs: d.buffs.map((b, j) => (j === i ? slot : b)) }));

  const usedKeys = new Set([...activeBuffs, hasCurse ? draft.curse : null].filter(Boolean).map(s => s!.key));

  const pickWeapon = (w: RivenWeapon) => {
    // Drop stats this weapon class cannot roll.
    const ok = (s: Slot | null) => (s && RIVEN_STAT_BY_KEY.get(s.key)?.base[w.rivenClass] !== undefined ? s : null);
    setDraft(d => ({ ...d, weaponName: w.name, buffs: d.buffs.map(ok), curse: ok(d.curse), rivenTitle: d.weaponName === w.name ? d.rivenTitle : undefined }));
    setPickerOpen(false);
  };

  return (
    <div className="space-y-6 stagger">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4">
        <div>
          <div className="eyebrow">Tools</div>
          <h1 className="font-display text-2xl font-semibold text-white tracking-tight mt-1">Riven Workshop</h1>
          <p className="text-xs text-zinc-400 mt-1 max-w-xl">
            Pick the weapon and stats, or paste a riven screenshot. Every value is checked against the range it can roll in for that weapon's disposition.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <button onClick={() => { setDraft(EMPTY); setLastRead(null); setPickerOpen(true); }} className="btn-ghost" title="Start over">
            <RotateCcw className="w-3.5 h-3.5" /> Reset
          </button>
          <button onClick={pasteClipboard} disabled={reading} className="btn-gold" title="Read a riven screenshot or stats text from the clipboard (Ctrl+V)">
            {reading ? <Loader2 className="w-4 h-4 animate-spin" /> : <Clipboard className="w-4 h-4" />}
            {reading ? 'Reading…' : 'Paste riven'}
            <span className="kbd !bg-black/10 !border-black/20 !text-[#1b1406]">Ctrl V</span>
          </button>
        </div>
      </div>

      {lastRead && (lastRead.misses.length > 0 || lastRead.unread.length > 0 || lastRead.notes.length > 0) && (
        <div className="panel px-4 py-3 flex items-start gap-3 text-xs">
          <AlertTriangle className="w-4 h-4 text-amber-300/80 mt-0.5 shrink-0" />
          <div className="flex-1 min-w-0">
            <div className="text-zinc-200">
              {lastRead.misses.length
                ? `Couldn't read the ${lastRead.misses.join(' or ')} from the ${lastRead.source === 'image' ? 'screenshot' : 'text'} — pick ${lastRead.misses.length > 1 ? 'them' : 'it'} below.`
                : lastRead.unread.length ? 'Read the riven. Some lines were skipped — check the stats match the card.' : 'Read the riven.'}
            </div>
            {lastRead.notes.map(n => <div key={n} className="text-zinc-400 mt-1">{n}</div>)}
            {lastRead.unread.length > 0 && (
              <div className="flex flex-wrap gap-1.5 mt-2">
                {lastRead.unread.map((l, i) => <span key={i} className="chip font-mono !font-normal !text-zinc-400 truncate max-w-[220px]">{l}</span>)}
              </div>
            )}
          </div>
          <button onClick={() => setLastRead(null)} className="icon-btn !w-6 !h-6" aria-label="Dismiss"><X className="w-3.5 h-3.5" /></button>
        </div>
      )}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
        {/* ---------------- Builder ---------------- */}
        <div className="lg:col-span-7 space-y-4">
          <WeaponCard
            weapons={weapons}
            weapon={weapon}
            open={pickerOpen || !weapon}
            onOpen={() => setPickerOpen(true)}
            onClose={() => setPickerOpen(false)}
            onPick={pickWeapon}
            title={draft.rivenTitle}
          />

          <section className={`panel p-5 space-y-4 ${weapon ? '' : 'opacity-50 pointer-events-none'}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="eyebrow">Stats</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">Layout changes every range — a curse boosts all buffs.</div>
              </div>
              <div className="segmented-control">
                {LAYOUTS.map(l => (
                  <button
                    key={l.id}
                    title={l.hint}
                    onClick={() => setDraft({ layout: l.id })}
                    className={`segmented-item !text-xs ${draft.layout === l.id ? 'segmented-item-active' : ''}`}
                  >
                    {l.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2.5">
              {Array.from({ length: buffCount }, (_, i) => (
                <StatSlot
                  key={`b${i}`}
                  index={i}
                  slot={draft.buffs[i]}
                  cls={cls}
                  dispo={weapon?.dispo ?? 1}
                  buffCount={buffCount}
                  hasCurse={hasCurse}
                  negative={false}
                  used={usedKeys}
                  onChange={s => setBuff(i, s)}
                  result={evaluation?.positiveStats.find(p => p.key === draft.buffs[i]?.key)}
                />
              ))}
              {hasCurse && (
                <StatSlot
                  index={3}
                  slot={draft.curse}
                  cls={cls}
                  dispo={weapon?.dispo ?? 1}
                  buffCount={buffCount}
                  hasCurse
                  negative
                  used={usedKeys}
                  onChange={s => setDraft({ curse: s })}
                  result={evaluation?.negativeStat}
                />
              )}
            </div>
          </section>

          <section className={`panel p-5 grid grid-cols-1 sm:grid-cols-3 gap-5 ${weapon ? '' : 'opacity-50 pointer-events-none'}`}>
            <Stepper label="Mastery rank" value={draft.masteryRank} min={8} max={16} onChange={v => setDraft({ masteryRank: v })} />
            <Stepper label="Rerolls" value={draft.rerolls} min={0} max={999} onChange={v => setDraft({ rerolls: v })} presets={[0, 10, 50]} />
            <div>
              <div className="eyebrow mb-2">Polarity</div>
              <div className="segmented-control w-full">
                {RIVEN_POLARITIES.map(p => (
                  <button key={p} onClick={() => setDraft({ polarity: p })} className={`segmented-item flex-1 !px-2 !text-xs ${draft.polarity === p ? 'segmented-item-active' : ''}`}>
                    {p}
                  </button>
                ))}
              </div>
            </div>
          </section>
        </div>

        {/* ---------------- Verdict ---------------- */}
        <div className="lg:col-span-5 lg:sticky lg:top-4 space-y-4">
          <VerdictCard weapon={weapon} evaluation={evaluation} market={market} rerolls={draft.rerolls} onCopy={copyWts} />
          <div className="text-[11px] text-zinc-500 flex flex-wrap gap-x-4 gap-y-1 px-1">
            <span><span className="kbd">Ctrl V</span> paste screenshot or text</span>
            <span><span className="kbd">Ctrl Shift C</span> copy sell message</span>
            <span className="inline-flex items-center gap-1"><ImageDown className="w-3 h-3" /> drop an image here</span>
          </div>
        </div>
      </div>

    </div>
  );
};

// ------------------------------------------------------------------
// Weapon
// ------------------------------------------------------------------

const DispoPips: React.FC<{ dispo: number; className?: string }> = ({ dispo, className = '' }) => {
  const dots = dispoDots(dispo);
  return (
    <span className={`inline-flex items-center gap-[3px] ${className}`} title={`Disposition ${dispo.toFixed(2)}× — higher means bigger riven stats`}>
      {Array.from({ length: 5 }, (_, i) => (
        <span key={i} className={`w-1.5 h-1.5 rounded-full ${i < dots ? 'bg-zinc-300' : 'bg-white/10'}`} />
      ))}
    </span>
  );
};

const WeaponCard: React.FC<{
  weapons: RivenWeapon[];
  weapon: RivenWeapon | null;
  open: boolean;
  title?: string;
  onOpen: () => void;
  onClose: () => void;
  onPick: (w: RivenWeapon) => void;
}> = ({ weapons, weapon, open, title, onOpen, onClose, onPick }) => {
  const [query, setQuery] = useState('');
  const [cls, setCls] = useState<RivenClass | 'all'>('all');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    inputRef.current?.focus();
  }, [open]);

  const results = useMemo(() => {
    const pool = cls === 'all' ? weapons : weapons.filter(w => w.rivenClass === cls);
    if (query.trim()) return wildSearch(pool, query, w => w.name, 40);
    // No query: popular riven weapons first, then everything.
    const popular = pool.filter(w => RIVEN_DEMAND[w.name.toLowerCase()]);
    return [...popular, ...pool.filter(w => !popular.includes(w))].slice(0, 40);
  }, [weapons, query, cls]);

  if (!open && weapon) {
    return (
      <section className="panel p-5 flex items-center gap-5">
        <ItemThumbnail name={weapon.name} size="xl" className="!w-28 !h-28 !min-w-[112px]" interactive />
        <div className="flex-1 min-w-0">
          <div className="eyebrow">Weapon</div>
          <div className="font-display text-2xl font-semibold text-white tracking-tight truncate mt-0.5">
            {weapon.name}
            {title && <span className="text-zinc-400 font-normal"> {title}</span>}
          </div>
          <div className="flex flex-wrap items-center gap-2 mt-2 text-xs text-zinc-400">
            <span className="chip">{RIVEN_CLASS_LABEL[weapon.rivenClass]}</span>
            <span className="chip"><DispoPips dispo={weapon.dispo} /> {weapon.dispo.toFixed(2)}×</span>
            {weapon.rivenFamily !== weapon.name && <span className="text-zinc-500">uses {weapon.rivenFamily} rivens</span>}
          </div>
        </div>
        <button onClick={onOpen} className="btn-secondary shrink-0">
          Change <ChevronDown className="w-3.5 h-3.5 text-zinc-500" />
        </button>
      </section>
    );
  }

  return (
    <section className="panel p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="eyebrow">Choose weapon</div>
        {weapon && <button onClick={onClose} className="icon-btn !w-7 !h-7" aria-label="Close"><X className="w-4 h-4" /></button>}
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <div className="relative flex-1">
          <Search className="w-4 h-4 text-zinc-500 absolute left-3 top-1/2 -translate-y-1/2" />
          <input
            ref={inputRef}
            value={query}
            onChange={e => setQuery(e.target.value)}
            onKeyDown={e => {
              if (e.key === 'Enter' && results[0]) onPick(results[0]);
              if (e.key === 'Escape' && weapon) onClose();
            }}
            placeholder={`Search ${weapons.length || ''} riven weapons — "rubi", "kuva bra", "tor*"`}
            className="input-modern w-full !pl-9"
          />
        </div>
        <div className="segmented-control overflow-x-auto no-scrollbar">
          {CLASSES.map(c => (
            <button key={c} onClick={() => setCls(c)} className={`segmented-item !text-xs !px-2.5 ${cls === c ? 'segmented-item-active' : ''}`}>
              {c === 'all' ? 'All' : RIVEN_CLASS_LABEL[c]}
            </button>
          ))}
        </div>
      </div>
      {!query && <div className="text-[11px] text-zinc-500 -mb-1">Popular riven weapons first</div>}
      <div className="grid grid-cols-3 sm:grid-cols-4 xl:grid-cols-5 gap-2 max-h-[360px] overflow-y-auto pr-1">
        {results.map((w, i) => (
          <button
            key={w.name}
            onClick={() => onPick(w)}
            className={`glass-card p-2.5 flex flex-col items-center gap-1.5 text-center ${weapon?.name === w.name ? '!border-amber-300/40' : ''} ${i === 0 && query ? '!border-white/20' : ''}`}
          >
            <ItemThumbnail name={w.name} size="lg" className="!w-16 !h-16 !border-0 !bg-transparent" />
            <span className="text-[11px] font-medium text-zinc-200 leading-tight line-clamp-2">{w.name}</span>
            <DispoPips dispo={w.dispo} />
          </button>
        ))}
        {!results.length && (
          <div className="col-span-full text-center text-xs text-zinc-500 py-8">
            {weapons.length ? 'No weapon matches.' : 'Loading weapons…'}
          </div>
        )}
      </div>
    </section>
  );
};

// ------------------------------------------------------------------
// Stat slot: chip picker + range slider
// ------------------------------------------------------------------

const StatSlot: React.FC<{
  index: number;
  slot: Slot | null;
  cls: RivenClass;
  dispo: number;
  buffCount: number;
  hasCurse: boolean;
  negative: boolean;
  used: Set<string>;
  result?: RivenStat;
  onChange: (slot: Slot | null) => void;
}> = ({ index, slot, cls, dispo, buffCount, hasCurse, negative, used, result, onChange }) => {
  const [picking, setPicking] = useState(!slot);
  useEffect(() => { if (!slot) setPicking(true); }, [slot]);

  const def = slot ? RIVEN_STAT_BY_KEY.get(slot.key) : undefined;
  const range = slot ? statRange(slot.key, cls, dispo, buffCount, hasCurse, negative) : null;
  const unit = def?.unit ?? '%';
  const style = slot
    ? negative ? CURSE_STYLE[curseRating(slot.key, cls)] : QUALITY_STYLE[buffQuality(slot.key, cls)]
    : '';
  const sign = negative !== Boolean(def?.inverted) ? '−' : '+';
  const mid = range ? (range[0] + range[1]) / 2 : 0;
  const shown = slot?.value ?? mid;
  const pct = range && slot?.value !== undefined ? Math.max(0, Math.min(1, (slot.value - range[0]) / (range[1] - range[0]))) : null;

  return (
    <div className={`rounded-xl border ${negative ? 'border-rose-400/10 bg-rose-400/[0.02]' : 'border-white/[0.05] bg-white/[0.015]'} p-3`}>
      <div className="flex items-center gap-3">
        <span className={`w-6 text-center font-display text-sm font-semibold ${negative ? 'text-rose-300/70' : 'text-zinc-500'}`}>
          {negative ? '−' : index + 1}
        </span>

        {slot && !picking ? (
          <>
            <button onClick={() => setPicking(true)} className={`chip !text-xs !py-1 !px-2.5 ${style}`} title="Change stat">
              {def ? statLabel(def, cls) : slot.key}
              <ChevronDown className="w-3 h-3 opacity-60" />
            </button>
            {range ? (
              <div className="flex-1 flex items-center gap-3 min-w-0">
                <input
                  type="range"
                  min={range[0]}
                  max={range[1]}
                  step={unit === '%' ? 0.1 : 0.01}
                  value={Math.max(range[0], Math.min(range[1], shown))}
                  onChange={e => onChange({ ...slot, value: Math.round(parseFloat(e.target.value) * 10) / 10 })}
                  className={`flex-1 min-w-0 ${negative ? 'accent-rose-300' : 'accent-sky-300'}`}
                  aria-label={`${def?.label} value`}
                />
                <div className="flex items-center gap-1 shrink-0">
                  <span className="text-zinc-500 text-sm">{sign}</span>
                  <input
                    type="number"
                    step={0.1}
                    value={slot.value ?? ''}
                    placeholder={fmt(mid)}
                    onChange={e => onChange({ ...slot, value: e.target.value === '' ? undefined : Math.abs(parseFloat(e.target.value)) })}
                    className="input-modern !py-1 !px-2 w-[72px] text-right tabular-nums font-mono !text-xs"
                  />
                  <span className="text-zinc-500 text-xs w-3">{unit}</span>
                </div>
              </div>
            ) : (
              <span className="flex-1 text-xs text-rose-300/80">Can't roll on {RIVEN_CLASS_LABEL[cls]}</span>
            )}
            <button onClick={() => onChange(null)} className="icon-btn !w-7 !h-7 shrink-0" aria-label="Clear stat"><X className="w-3.5 h-3.5" /></button>
          </>
        ) : (
          <span className="flex-1 text-xs text-zinc-400">{negative ? 'Pick the curse' : `Pick buff ${index + 1}`}</span>
        )}
        {slot && picking && (
          <button onClick={() => setPicking(false)} className="icon-btn !w-7 !h-7" aria-label="Keep current stat"><X className="w-3.5 h-3.5" /></button>
        )}
      </div>

      {slot && !picking && range && (
        <div className="flex items-center gap-3 mt-2 pl-9 text-[11px] text-zinc-500">
          <span className="tabular-nums font-mono">{fmt(range[0])}{unit} – {fmt(range[1])}{unit}</span>
          {pct !== null && !result?.outOfRange && (
            <span className={pct >= 0.8 ? 'text-emerald-300/90' : pct <= 0.2 ? 'text-rose-300/80' : ''}>
              {Math.round(pct * 100)}% roll
            </span>
          )}
          {result?.outOfRange && (
            <span className="text-amber-300/90 inline-flex items-center gap-1">
              <AlertTriangle className="w-3 h-3" /> outside range — misread, or disposition changed
            </span>
          )}
          {slot.value === undefined && <span>drag to the value on the card</span>}
          {negative && <span className="ml-auto">{curseRating(slot.key, cls)} curse</span>}
        </div>
      )}

      {picking && (
        <StatPicker
          cls={cls}
          negative={negative}
          used={used}
          current={slot?.key}
          onPick={key => { onChange({ key }); setPicking(false); }}
        />
      )}
    </div>
  );
};

const StatPicker: React.FC<{
  cls: RivenClass;
  negative: boolean;
  used: Set<string>;
  current?: string;
  onPick: (key: string) => void;
}> = ({ cls, negative, used, current, onPick }) => {
  const stats = statsForClass(cls);
  return (
    <div className="mt-3 pl-9 space-y-2">
      {GROUPS.map(g => {
        const list = stats.filter(s => s.group === g.id);
        if (!list.length) return null;
        return (
          <div key={g.id} className="flex items-start gap-2">
            <span className="text-[10px] uppercase tracking-wider text-zinc-600 w-16 pt-1.5 shrink-0">{g.label}</span>
            <div className="flex flex-wrap gap-1.5">
              {list.map(s => {
                const style = negative ? CURSE_STYLE[curseRating(s.key, cls)] : QUALITY_STYLE[buffQuality(s.key, cls)];
                const taken = used.has(s.key) && s.key !== current;
                return (
                  <button
                    key={s.key}
                    disabled={taken}
                    onClick={() => onPick(s.key)}
                    className={`chip !text-[11px] !py-1 transition-transform hover:scale-[1.04] disabled:opacity-25 disabled:hover:scale-100 ${style} ${s.key === current ? 'ring-1 ring-white/30' : ''}`}
                  >
                    {statLabel(s, cls).replace(/^Damage to /, 'vs ')}
                  </button>
                );
              })}
            </div>
          </div>
        );
      })}
      <div className="flex gap-3 text-[10px] text-zinc-500 pt-1">
        {negative ? (
          <>
            <span className="text-emerald-300/80">● harmless</span>
            <span className="text-amber-300/80">● minor</span>
            <span className="text-rose-300/80">● harmful</span>
          </>
        ) : (
          <>
            <span className="text-amber-200/80">● core</span>
            <span className="text-sky-200/80">● good</span>
            <span>● filler</span>
            <span className="text-zinc-600">● junk</span>
          </>
        )}
      </div>
    </div>
  );
};

// ------------------------------------------------------------------
// Steppers & verdict
// ------------------------------------------------------------------

const Stepper: React.FC<{ label: string; value: number; min: number; max: number; presets?: number[]; onChange: (v: number) => void }> = ({ label, value, min, max, presets, onChange }) => {
  const set = (v: number) => onChange(Math.max(min, Math.min(max, v)));
  return (
    <div>
      <div className="eyebrow mb-2">{label}</div>
      <div className="flex items-center gap-1.5">
        <button onClick={() => set(value - 1)} className="icon-btn border border-white/[0.08]" aria-label={`Lower ${label}`}><Minus className="w-3.5 h-3.5" /></button>
        <input
          type="number"
          value={value}
          onChange={e => set(parseInt(e.target.value || '0', 10))}
          className="input-modern !py-1.5 !px-2 w-14 text-center tabular-nums font-mono"
        />
        <button onClick={() => set(value + 1)} className="icon-btn border border-white/[0.08]" aria-label={`Raise ${label}`}><Plus className="w-3.5 h-3.5" /></button>
      </div>
      {presets && (
        <div className="flex gap-1 mt-2">
          {presets.map(p => (
            <button key={p} onClick={() => set(p)} className={`chip !text-[10px] ${value === p ? '!text-white !border-white/25' : ''}`}>{p === 0 ? 'Unrolled' : p}</button>
          ))}
        </div>
      )}
    </div>
  );
};

const ScoreRing: React.FC<{ score: number; grade: RivenEvaluation['rollGrade'] }> = ({ score, grade }) => {
  const r = 46;
  const c = 2 * Math.PI * r;
  const g = GRADE_STYLE[grade];
  return (
    <div className="relative w-[120px] h-[120px] shrink-0">
      <svg viewBox="0 0 108 108" className="w-full h-full -rotate-90">
        <circle cx="54" cy="54" r={r} fill="none" stroke="rgba(255,255,255,0.06)" strokeWidth="6" />
        <circle
          cx="54" cy="54" r={r} fill="none" stroke={g.ring} strokeWidth="6" strokeLinecap="round"
          strokeDasharray={c} strokeDashoffset={c * (1 - score / 100)}
          style={{ transition: 'stroke-dashoffset 0.5s cubic-bezier(.2,.8,.2,1), stroke 0.3s' }}
        />
      </svg>
      <div className="absolute inset-0 flex flex-col items-center justify-center">
        <span className={`font-display text-4xl font-semibold leading-none ${g.text}`}>{grade === 'Trash' ? 'D' : grade}</span>
        <span className="text-[11px] text-zinc-500 tabular-nums mt-1">{score}/100</span>
      </div>
    </div>
  );
};

const VerdictCard: React.FC<{
  weapon: RivenWeapon | null;
  evaluation: RivenEvaluation | null;
  market: Market | null;
  rerolls: number;
  onCopy: () => void;
}> = ({ weapon, evaluation, market, rerolls, onCopy }) => {
  if (!weapon || !evaluation) {
    return (
      <section className="panel p-8 text-center">
        <Sparkles className="w-6 h-6 text-zinc-600 mx-auto" />
        <div className="text-sm text-zinc-300 font-medium mt-3">{weapon ? 'Pick at least one buff' : 'Pick a weapon to start'}</div>
        <div className="text-xs text-zinc-500 mt-1">…or paste a riven screenshot with <span className="kbd">Ctrl V</span></div>
      </section>
    );
  }
  const verdict = VERDICT_LABEL[evaluation.verdict];
  const de = rerolls === 0 ? market?.unrolled ?? market?.rerolled : market?.rerolled;
  const lines = [...evaluation.positiveStats, ...(evaluation.negativeStat ? [evaluation.negativeStat] : [])];

  return (
    <section className="panel p-5 space-y-5">
      <div className="flex items-center gap-5">
        <ScoreRing score={evaluation.score} grade={evaluation.rollGrade} />
        <div className="min-w-0 space-y-2">
          <span className={`inline-flex items-center px-2.5 py-1 rounded-full border text-xs font-semibold ${verdict.style}`}>{verdict.label}</span>
          <div className="flex items-baseline gap-1.5">
            <PlatinumIcon className="w-5 h-5 self-center" />
            <span className="kpi-value !text-3xl text-white">{evaluation.estimatedPlat.avg}</span>
            <span className="text-xs text-zinc-500 tabular-nums">{evaluation.estimatedPlat.min}–{evaluation.estimatedPlat.max}p</span>
          </div>
          <div className="text-[11px] text-zinc-500">
            {evaluation.marketSource === 'de' && de
              ? `From DE weekly trades: avg ${Math.round(de.avg)}p across ${de.pop} ${rerolls === 0 ? 'unrolled' : 'rolled'} sales`
              : 'Estimate — sync DE riven stats for real trade prices'}
          </div>
        </div>
      </div>

      <div className="space-y-2.5">
        {lines.map(s => {
          const def = RIVEN_STAT_BY_KEY.get(s.key!);
          const pct = s.rollQuality;
          const color = s.isNegative
            ? s.curseRating === 'harmless' ? 'bg-emerald-300' : s.curseRating === 'minor' ? 'bg-amber-300' : 'bg-rose-300'
            : 'bg-sky-300';
          return (
            <div key={`${s.key}${s.isNegative}`} className="text-xs">
              <div className="flex justify-between gap-2">
                <span className={s.isNegative ? (s.curseRating === 'harmless' ? 'text-emerald-300' : 'text-rose-300') : 'text-zinc-100'}>
                  <span className="tabular-nums font-mono">{s.isNegative !== Boolean(def?.inverted) ? '−' : '+'}{fmt(Math.abs(s.value))}{def?.unit ?? '%'}</span> {s.stat}
                </span>
                <span className="text-zinc-500">
                  {s.isNegative ? s.curseRating : buffQuality(s.key!, evaluation.rivenClass!)}
                </span>
              </div>
              <div className="h-1 rounded-full bg-white/[0.06] mt-1.5 relative overflow-hidden">
                {pct !== undefined && !s.outOfRange
                  ? <div className={`absolute inset-y-0 left-0 rounded-full ${color} opacity-70`} style={{ width: `${Math.max(4, pct * 100)}%` }} />
                  : <div className="absolute inset-0 bg-[repeating-linear-gradient(90deg,rgba(255,255,255,0.08)_0_4px,transparent_4px_8px)]" />}
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-xs text-zinc-300 leading-relaxed border-t border-white/[0.06] pt-4">{evaluation.explanation}</p>

      <div className="flex items-center justify-between gap-2">
        <span className="text-[11px] text-zinc-500">{RIVEN_CLASS_LABEL[weapon.rivenClass]} · dispo {weapon.dispo.toFixed(2)}×</span>
        <button onClick={onCopy} className="btn-secondary !text-xs">
          <Copy className="w-3.5 h-3.5 text-zinc-400" /> Copy WTS
        </button>
      </div>
    </section>
  );
};
