// One entry point for the AlecaFrame bridge: read the snapshot, price it, advise.
import { readSnapshot } from './decrypt';
import { buildVault } from './vault';
import { loadPrices, type PriceIndex } from './prices';
import { buildReport } from './advisor';
import { checkAleca } from './paths';
import { activitySinceSnapshot } from './game_log';
import type { AdvisorReport, AlecaVault } from '../../shared/aleca';

export { checkAleca, alecaRoot, lastDataPath } from './paths';
export { readSnapshot, readDeltas, AlecaDecryptError } from './decrypt';
export { buildVault } from './vault';
export { loadPrices } from './prices';
export { buildReport } from './advisor';
export { reference, resetReference } from './reference';
export { KNOWLEDGE_AS_OF } from './meta';
export { readGameLog, activitySinceSnapshot, eeLogPath } from './game_log';

export interface AdvisorRun {
  vault: AlecaVault;
  report: AdvisorReport;
}

/** Read the current snapshot and produce the full advisor report. */
export async function runAdvisor(opts: { offline?: boolean } = {}): Promise<AdvisorRun> {
  const availability = checkAleca();
  if (!availability.hasSnapshot) throw new Error(availability.problem ?? 'No AlecaFrame snapshot found.');
  const vault = buildVault(readSnapshot());
  const prices: PriceIndex = await loadPrices({ offline: opts.offline });
  return { vault, report: buildReport(vault, prices, activitySinceSnapshot(vault.sourceMtime)) };
}
