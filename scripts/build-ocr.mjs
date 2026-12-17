// build-ocr compiles the bundled OCR helper (wft-ocr-cli.exe) in release mode. Rust bakes the source
// path of every dependency into the binary for panic messages, which would ship this machine's home
// folder (and with it the Windows user name) to everyone, so those prefixes are remapped first.
//
//   node scripts/build-ocr.mjs
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');

const remaps = [
  `--remap-path-prefix=${os.homedir()}=~`,
  `--remap-path-prefix=${root}=.`
];
const rustflags = [process.env.RUSTFLAGS, ...remaps].filter(Boolean).join(' ');

const res = spawnSync(
  'cargo',
  ['build', '--release', '--manifest-path', path.join(root, 'rust', 'Cargo.toml'), '-p', 'wft-ocr', '--bin', 'wft-ocr-cli'],
  { stdio: 'inherit', env: { ...process.env, RUSTFLAGS: rustflags } }
);
process.exit(res.status ?? 1);
