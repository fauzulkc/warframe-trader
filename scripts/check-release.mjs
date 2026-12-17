// check-release scans a packaged build for anything that would identify this machine or its owner:
// the home folder (which holds the Windows user name), this project's folder, and the bundled
// copy of a personal vault. It fails the build if any turn up, so a fresh install starts empty.
//
//   node scripts/check-release.mjs [release/<version>/win-unpacked]
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(path.dirname(new URL(import.meta.url).pathname.replace(/^\/(\w:)/, '$1')), '..');
const version = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8')).version;
const target = path.resolve(root, process.argv[2] ?? path.join('release', version, 'win-unpacked'));

const variants = p => [p, p.replace(/\\/g, '/'), p.replace(/\\/g, '\\\\')];
const needles = [...new Set([...variants(os.homedir()), ...variants(root)])]
  .map(n => Buffer.from(n.toLowerCase(), 'utf8'));

function* walk(dir) {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) yield* walk(full);
    else yield full;
  }
}

if (!fs.existsSync(target)) {
  console.error(`check-release: ${target} does not exist; build first.`);
  process.exit(1);
}

const problems = [];
for (const file of walk(target)) {
  const rel = path.relative(target, file);
  if (/vault\.sqlite$|squad_database\.json$/i.test(rel)) problems.push(`${rel}: personal data file`);
  const bytes = fs.readFileSync(file);
  // Lower-case ASCII in place so the match ignores case without decoding the whole file.
  for (let i = 0; i < bytes.length; i++) if (bytes[i] >= 65 && bytes[i] <= 90) bytes[i] |= 32;
  for (const n of needles) {
    if (bytes.includes(n)) { problems.push(`${rel}: contains "${n.toString()}"`); break; }
  }
}

if (problems.length) {
  console.error('check-release: the build contains personal data:\n  ' + problems.join('\n  '));
  process.exit(1);
}
console.log(`check-release: ${target} is clean.`);
