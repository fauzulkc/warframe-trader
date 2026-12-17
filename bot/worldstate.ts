export interface WorldStateSummary {
  baro: {
    active: boolean;
    character: string;
    location: string;
    activation: string;
    expiry: string;
    inventory: { item: string; ducats: number; credits: number }[];
    startString: string;
    endString: string;
    nextArrivalMs: number;
  };
  marketLiquidity: {
    isPeak: boolean;
    statusText: string;
    description: string;
    nextPeakChange: string;
  };
  weeklyReset: {
    nextResetIso: string;
    nextResetRelative: string;
    ironWakeAvailable: boolean;
    circuitRotation: string;
  };
}

// 7-Week Warframe Steel Path Circuit Incarnon Schedule
const CIRCUIT_ROTATIONS = [
  'Rotation 1: Braton, Lato, Skana, Paris, Kunai',
  'Rotation 2: Boar, Gammacor, Angstrum, Gorgon, Anku',
  'Rotation 3: Bo, Latron, Furis, Furax, Strun',
  'Rotation 4: Lex, Magistar, Boltor, Bronco, Ceramic Dagger',
  'Rotation 5: Torid, Dual Toxocyst, Dual Ichor, Miter, Atomos',
  'Rotation 6: Ack & Brunt, Soma, Vasto, Nami Solo, Burston',
  'Rotation 7: Zylok, Sibear, Dread, Despair, Hate'
];

export async function fetchWorldState(): Promise<WorldStateSummary> {
  let baroData: any = null;

  try {
    const res = await fetch('https://api.warframestat.us/pc/voidTrader');
    if (res.ok) {
      baroData = await res.json();
    }
  } catch (err) {
    console.warn('[WorldState] Failed fetching voidTrader, using fallback timer:', err);
  }

  // Calculate Baro Arrival if API is down
  const now = Date.now();
  const nextArrival = baroData?.activation ? new Date(baroData.activation).getTime() : now + 5 * 24 * 3600 * 1000;
  const isBaroActive = baroData ? Boolean(baroData.active) : false;

  // Market Liquidity Window (Peak: 18:00 - 02:00 UTC)
  const utcHour = new Date().getUTCHours();
  const isPeak = (utcHour >= 18 || utcHour < 2);

  // Weekly Reset: Sunday Midnight / Monday 00:00 UTC
  const nextMonday = new Date();
  nextMonday.setUTCHours(0, 0, 0, 0);
  nextMonday.setUTCDate(nextMonday.getUTCDate() + ((1 + 7 - nextMonday.getUTCDay()) % 7 || 7));

  // Determine Circuit Rotation based on Unix Epoch weeks
  const weekNumber = Math.floor(now / (7 * 24 * 3600 * 1000));
  const circuitIdx = (weekNumber + 2) % CIRCUIT_ROTATIONS.length;

  return {
    baro: {
      active: isBaroActive,
      character: baroData?.character || "Baro Ki'Teer",
      location: baroData?.location || 'Orcus Relay (Pluto)',
      activation: baroData?.activation || new Date(nextArrival).toISOString(),
      expiry: baroData?.expiry || new Date(nextArrival + 48 * 3600 * 1000).toISOString(),
      inventory: baroData?.inventory || [],
      startString: baroData?.startString || 'in few days',
      endString: baroData?.endString || '48h',
      nextArrivalMs: nextArrival
    },
    marketLiquidity: {
      isPeak,
      statusText: isPeak ? '🟢 HIGH LIQUIDITY (PRIME WINDOW)' : '🟡 MODERATE / OFF-PEAK',
      description: isPeak
        ? 'Active overlap of EU evening & NA afternoon. Highest buyer volume! Best time to list sets & rivens.'
        : 'Slower buyer responses. Good time for bargain hunting and picking up cheap buy-orders.',
      nextPeakChange: isPeak ? '02:00 UTC' : '18:00 UTC'
    },
    weeklyReset: {
      nextResetIso: nextMonday.toISOString(),
      nextResetRelative: `<t:${Math.floor(nextMonday.getTime() / 1000)}:R>`,
      ironWakeAvailable: true,
      circuitRotation: CIRCUIT_ROTATIONS[circuitIdx] || CIRCUIT_ROTATIONS[0]
    }
  };
}
