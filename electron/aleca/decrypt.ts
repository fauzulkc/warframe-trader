// Reads AlecaFrame's account snapshot.
//
// AlecaFrame stores the inventory it pulled from Warframe's own API in
// lastData.dat, AES-128-CBC with a key and IV that are fixed in the client and
// documented by the community parsers (Sainan/alecaframe-inventory-parser,
// nrbdev/AlecaFrame-Data-Parser). This is the user's own account data on their
// own machine; nothing leaves the box and AlecaFrame's files are never written.
//
// If AlecaFrame ever rotates the scheme, ALECAFRAME_KEY / ALECAFRAME_IV override
// the constants without a rebuild, same escape hatch the community tools expose.
import crypto from 'crypto';
import fs from 'fs';
import { lastDataPath, deltasPath } from './paths';

const DEFAULT_KEY = 'LEO-ALEC\tEO-ALEC';
const DEFAULT_IV = Buffer.from([49, 50, 70, 71, 66, 51, 54, 45, 76, 69, 51, 45, 113, 61, 57, 0]);

function key(): Buffer {
  const override = process.env.ALECAFRAME_KEY;
  return Buffer.from(override ?? DEFAULT_KEY, override ? 'utf-8' : 'latin1');
}

function iv(): Buffer {
  const override = process.env.ALECAFRAME_IV;
  return override ? Buffer.from(override, 'utf-8') : DEFAULT_IV;
}

export class AlecaDecryptError extends Error {}

/** Decrypt one AlecaFrame .dat blob into the JSON text it holds. */
export function decryptBlob(buf: Buffer): string {
  const k = key();
  const i = iv();
  if (k.length !== 16 || i.length !== 16) {
    throw new AlecaDecryptError(`Key and IV must be 16 bytes (got ${k.length}/${i.length}).`);
  }
  if (!buf.length || buf.length % 16 !== 0) {
    throw new AlecaDecryptError(`Snapshot is ${buf.length} bytes, not a whole number of AES blocks — it is probably mid-write.`);
  }
  try {
    const d = crypto.createDecipheriv('aes-128-cbc', k, i);
    return Buffer.concat([d.update(buf), d.final()]).toString('utf-8');
  } catch (err) {
    throw new AlecaDecryptError(
      `Could not decrypt the AlecaFrame snapshot (${(err as Error).message}). ` +
        'AlecaFrame may have changed its format; set ALECAFRAME_KEY and ALECAFRAME_IV to the new values.'
    );
  }
}

/** The outer wrapper AlecaFrame writes: inventory plus the last sync's mission rewards. */
export interface AlecaSnapshot {
  /** Warframe's own inventory payload, already parsed. */
  inventory: Record<string, any>;
  /** Credits/plat deltas and mission rewards from the most recent sync. */
  wrapper: Record<string, any>;
  mtime: Date;
}

export function readSnapshot(file = lastDataPath()): AlecaSnapshot {
  const stat = fs.statSync(file);
  const text = decryptBlob(fs.readFileSync(file));
  let wrapper: Record<string, any>;
  try {
    wrapper = JSON.parse(text);
  } catch (err) {
    throw new AlecaDecryptError(`Snapshot decrypted but is not JSON (${(err as Error).message}).`);
  }
  // The real inventory is a JSON string nested inside the wrapper.
  const inner = typeof wrapper.InventoryJson === 'string' ? JSON.parse(wrapper.InventoryJson) : wrapper;
  return { inventory: inner, wrapper, mtime: stat.mtime };
}

/** Previous-state blob AlecaFrame keeps for the running session, used for "what changed". */
export function readDeltas(file = deltasPath()): Record<string, any> | null {
  try {
    return JSON.parse(decryptBlob(fs.readFileSync(file)));
  } catch {
    return null;
  }
}
