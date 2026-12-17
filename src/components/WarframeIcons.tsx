import React, { useState } from 'react';
import { useStore } from '../store/useStore';
import type { BrowseItem } from '@shared/types';

// Official Warframe CDN Base
const WFCD_IMG_BASE = 'https://cdn.warframestat.us/img/';

/**
 * Resolves canonical image names from Warframe items database
 */
export function getItemImageName(itemName: string, category?: string): string {
  const name = itemName.trim();
  const lower = name.toLowerCase();

  // 1. Prime Components
  if (/chassis/i.test(lower)) return 'GenericWarframePrimeChassis.png';
  if (/neuroptics|helmet/i.test(lower)) return 'GenericWarframePrimeHelmet.png';
  if (/systems/i.test(lower)) return 'GenericWarframePrimeSystem.png';
  if (/barrel/i.test(lower)) return 'GenericGunPrimeBarrel.png';
  if (/receiver/i.test(lower)) return 'GenericGunPrimeReceiver.png';
  if (/stock/i.test(lower)) return 'GenericGunPrimeStock.png';
  if (/blade/i.test(lower)) return 'GenericWeaponPrimeBlade.png';
  if (/handle|hilt|gauntlet/i.test(lower)) return 'GenericWeaponPrimeHilt.png';
  if (/carapace/i.test(lower)) return 'GenericWarframePrimeChassis.png';
  if (/cerebrum/i.test(lower)) return 'GenericWarframePrimeHelmet.png';

  // 2. Relics by Era
  if (/relic/i.test(lower) || category === 'Relics') {
    if (/lith/i.test(lower)) return 'RelicLithD.png';
    if (/meso/i.test(lower)) return 'RelicMesoD.png';
    if (/neo/i.test(lower)) return 'RelicNeoD.png';
    if (/axi/i.test(lower)) return 'RelicAxiD.png';
    if (/requiem/i.test(lower)) return 'RelicAxiD.png';
    return 'RelicNeoD.png';
  }

  // 3. Known Warframe Sets & Frames
  if (/hydroid/i.test(lower)) return 'HydroidPrime.png';
  if (/valkyr/i.test(lower)) return 'ValkyrPrime.png';
  if (/pyrana/i.test(lower)) return 'PyranaPrime.png';
  if (/rubico/i.test(lower)) return 'RubicoPrime.png';
  if (/banshee/i.test(lower)) return 'BansheePrime.png';
  if (/limbo/i.test(lower)) return 'LimboPrime.png';
  if (/nyx/i.test(lower)) return 'NyxPrime.png';
  if (/mirage/i.test(lower)) return 'MiragePrime.png';
  if (/zephyr/i.test(lower)) return 'ZephyrPrime.png';
  if (/nova/i.test(lower)) return 'NovaPrime.png';
  if (/rhino/i.test(lower)) return 'RhinoPrime.png';
  if (/saryn/i.test(lower)) return 'SarynPrime.png';
  if (/mesa/i.test(lower)) return 'MesaPrime.png';
  if (/ash/i.test(lower)) return 'AshPrime.png';

  // 4. Weapons
  if (/supra/i.test(lower)) return 'Supra.png';
  if (/torid/i.test(lower)) return 'Torid.png';
  if (/tonkkatt|tonfa/i.test(lower)) return 'GrnChainSawTonfa.png';
  if (/acrid/i.test(lower)) return 'Acrid.png';
  if (/zylok/i.test(lower)) return 'ConclaveLeverPistol.png';
  if (/gammacor/i.test(lower)) return 'Gammacor.png';
  if (/hystrix/i.test(lower)) return 'Hystrix.png';
  if (/sonicor/i.test(lower)) return 'Sonicor.png';
  if (/skiajati/i.test(lower)) return 'Skiajati.png';
  if (/zenistar/i.test(lower)) return 'Zenistar.png';
  if (/gram/i.test(lower)) return 'GramPrime.png';
  if (/guandao/i.test(lower)) return 'Guandao.png';
  if (/halikar/i.test(lower)) return 'Halikar.png';
  if (/hate/i.test(lower)) return 'Hate.png';
  if (/lesion/i.test(lower)) return 'Lesion.png';
  if (/gazal/i.test(lower)) return 'GazalMachete.png';
  if (/venka/i.test(lower)) return 'VenkaPrime.png';
  if (/wyrm/i.test(lower)) return 'WyrmPrime.png';

  // 5. Mods
  if (/vital sense/i.test(lower)) return 'RifleCritDamageMod.jpg';
  if (/galvanized chamber/i.test(lower)) return 'WeaponFireIterationsSPModMods.jpg';
  if (/serration/i.test(lower)) return 'RifleDamageMod.jpg';
  if (/split chamber/i.test(lower)) return 'RifleMultishotMod.jpg';

  // 6. Generic Blueprints
  if (/blueprint/i.test(lower)) return 'blueprint.png';

  // Clean fallback based on title case
  const sanitized = name.replace(/[^a-zA-Z0-9]/g, '');
  return `${sanitized}.png`;
}

export function getItemImageUrl(itemName: string, category?: string): string {
  const imageName = getItemImageName(itemName, category);
  return `${WFCD_IMG_BASE}${imageName}`;
}

/** Resolve the catalog entry for an inventory-style name ("X Blueprint", "X [30]"). */
export function useCatalogEntry(name: string): BrowseItem | undefined {
  const byName = useStore(st => st.browseByName);
  const lower = name.toLowerCase().replace(/\s*\[\d+\]\s*$/, '').trim();
  return byName.get(lower) ?? byName.get(lower.replace(/\s+blueprint$/, '')) ?? byName.get(lower.replace(/\s+set$/, ''));
}

const SIZES = {
  sm: 'w-8 h-8 min-w-[32px]',
  md: 'w-11 h-11 min-w-[44px]',
  lg: 'w-14 h-14 min-w-[56px]',
  xl: 'w-20 h-20 min-w-[80px]',
  hero: 'w-full aspect-square'
};

/**
 * Item picture from the official item image set. Prime parts show their set's
 * artwork (recognisable at a glance) with the part icon as a corner badge.
 */
export const ItemThumbnail: React.FC<{
  name: string;
  category?: string;
  className?: string;
  size?: keyof typeof SIZES;
  /** Click opens the item drawer. */
  interactive?: boolean;
}> = ({ name, category, className = '', size = 'md', interactive = false }) => {
  const entry = useCatalogEntry(name);
  const openItem = useStore(st => st.openItem);
  const [failed, setFailed] = useState<string | null>(null);
  const [isLoaded, setIsLoaded] = useState(false);

  const primary = entry?.imageName ? `${WFCD_IMG_BASE}${entry.imageName}` : getItemImageUrl(name, category);
  const badge = entry?.partImageName && entry.partImageName !== 'blueprint.png' ? `${WFCD_IMG_BASE}${entry.partImageName}` : null;
  const hasError = failed === primary;
  const big = size === 'xl' || size === 'hero';

  return (
    <div
      onClick={interactive ? e => { e.stopPropagation(); openItem(name.replace(/\s*\[\d+\]$/, '')); } : undefined}
      title={interactive ? `${name} — details` : undefined}
      className={`${interactive ? 'cursor-pointer hover:border-white/20 hover:scale-[1.04] transition-transform' : ''} relative rounded-xl overflow-hidden bg-[radial-gradient(circle_at_50%_35%,rgba(255,255,255,0.07),rgba(255,255,255,0.015)_70%)] border border-white/[0.06] flex items-center justify-center shrink-0 ${big ? 'p-3' : 'p-1'} ${SIZES[size]} ${className}`}
    >
      {!hasError ? (
        <img
          src={primary}
          alt=""
          loading="lazy"
          draggable={false}
          onLoad={() => setIsLoaded(true)}
          onError={() => setFailed(primary)}
          className={`w-full h-full object-contain drop-shadow-[0_6px_12px_rgba(0,0,0,0.5)] transition-opacity duration-300 ${isLoaded ? 'opacity-100' : 'opacity-0'}`}
        />
      ) : (
        <span className={`font-display font-semibold text-zinc-500 select-none ${big ? 'text-3xl' : 'text-sm'}`}>
          {name ? name.charAt(0).toUpperCase() : '?'}
        </span>
      )}
      {!isLoaded && !hasError && <span className="absolute inset-0 skeleton !rounded-none" />}
      {badge && (
        <img
          src={badge}
          alt=""
          draggable={false}
          className={`absolute bottom-0.5 right-0.5 rounded-md bg-black/70 border border-white/10 p-0.5 object-contain ${big ? 'w-8 h-8' : 'w-1/3 h-1/3'}`}
        />
      )}
    </div>
  );
};

/**
 * Authentic Warframe Platinum Token Icon
 */
export const PlatinumIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={`inline-block shrink-0 ${className}`}
  >
    <defs>
      <linearGradient id="platGrad" x1="0" y1="0" x2="24" y2="24" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#E2F1FC" />
        <stop offset="45%" stopColor="#7CC3EA" />
        <stop offset="100%" stopColor="#3B8CB7" />
      </linearGradient>
      <linearGradient id="platInner" x1="12" y1="4" x2="12" y2="20" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FFFFFF" />
        <stop offset="100%" stopColor="#A8D5F2" />
      </linearGradient>
    </defs>
    {/* Outer Hexagon / Coin */}
    <polygon
      points="12,2 21,7.2 21,16.8 12,22 3,16.8 3,7.2"
      fill="url(#platGrad)"
      stroke="#194C69"
      strokeWidth="1.2"
    />
    {/* Inner Diamond */}
    <polygon
      points="12,5.5 17.5,12 12,18.5 6.5,12"
      fill="url(#platInner)"
      stroke="#2A6F96"
      strokeWidth="0.8"
    />
    {/* Center Core */}
    <circle cx="12" cy="12" r="2" fill="#1C5373" />
  </svg>
);

/**
 * Orokin Ducat coin, drawn inline so it renders offline
 */
export const DucatIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg viewBox="0 0 24 24" fill="none" xmlns="http://www.w3.org/2000/svg" className={`inline-block shrink-0 ${className}`}>
    <defs>
      <linearGradient id="ducatGrad" x1="4" y1="3" x2="20" y2="21" gradientUnits="userSpaceOnUse">
        <stop offset="0%" stopColor="#FCE7A8" />
        <stop offset="50%" stopColor="#E3AE45" />
        <stop offset="100%" stopColor="#9A6A1C" />
      </linearGradient>
    </defs>
    <circle cx="12" cy="12" r="9.5" fill="url(#ducatGrad)" stroke="#6E4A12" strokeWidth="1.1" />
    <circle cx="12" cy="12" r="6.6" fill="none" stroke="#7A5316" strokeWidth="0.9" opacity="0.8" />
    <path d="M12 7.2 15.2 12 12 16.8 8.8 12Z" fill="#FFF3CC" stroke="#7A5316" strokeWidth="0.8" />
  </svg>
);

/**
 * Authentic Warframe Lotus Flower Emblem (Tenno Insignia)
 */
export const LotusIcon: React.FC<{ className?: string }> = ({ className = 'w-4 h-4' }) => (
  <svg
    viewBox="0 0 24 24"
    fill="currentColor"
    xmlns="http://www.w3.org/2000/svg"
    className={`inline-block shrink-0 ${className}`}
  >
    <path d="M12 2C10.5 4.5 8 7 8 9.5C8 11.2 9.2 12.5 10.7 13.1C9.1 13.5 7.5 14.5 6.6 16C5.5 17.8 5.7 20.2 7 21.8C8.5 20.3 9.7 18.5 10.5 16.5C11.3 18.8 11.8 21.1 12 22C12.2 21.1 12.7 18.8 13.5 16.5C14.3 18.5 15.5 20.3 17 21.8C18.3 20.2 18.5 17.8 17.4 16C16.5 14.5 14.9 13.5 13.3 13.1C14.8 12.5 16 11.2 16 9.5C16 7 13.5 4.5 12 2ZM12 8C12.8 8 13.5 8.7 13.5 9.5C13.5 10.3 12.8 11 12 11C11.2 11 10.5 10.3 10.5 9.5C10.5 8.7 11.2 8 12 8Z" />
  </svg>
);
