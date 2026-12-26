#!/usr/bin/env node
// Resets a household's password by hand (there is no email to reset it with).
//
//   npm run reset-password -- <username>            the live database
//   npm run reset-password -- <username> --local    the `npm run dev` database
//
// Makes a temporary password, stores its hash, signs the household out on
// every device, and prints the password to pass on. The household is asked to
// choose a new one when they next sign in.

import { execFileSync } from 'node:child_process';
import { hashPassword, checkUsername } from '../account/server/crypto.js';

const args = process.argv.slice(2);
const local = args.includes('--local');
const name = args.find((a) => !a.startsWith('--'));
const u = checkUsername(name);
if (!name || u.error) {
  console.error('Usage: npm run reset-password -- <username> [--local]');
  process.exit(1);
}

const words = ['apple', 'river', 'tiger', 'cloud', 'maple', 'pebble', 'comet', 'lemon', 'otter', 'piano', 'rocket', 'willow'];
const rand = (n) => crypto.getRandomValues(new Uint32Array(1))[0] % n;
const temp = `${words[rand(words.length)]}-${words[rand(words.length)]}-${rand(900) + 100}`;
const hash = await hashPassword(temp);

const q = (s) => `'${s.replace(/'/g, "''")}'`;
const household = `(SELECT id FROM households WHERE username_key = ${q(u.key)})`;
const statements = [
  `UPDATE households SET pw_hash = ${q(hash)}, must_change = 1, failed = 0, locked_until = 0, updated_at = ${Date.now()} WHERE username_key = ${q(u.key)};`,
  `DELETE FROM sessions WHERE household_id = ${household};`,
  `SELECT COUNT(*) AS found FROM households WHERE username_key = ${q(u.key)};`,
];

const out = execFileSync('npx', ['wrangler', 'd1', 'execute', 'chess_db', local ? '--local' : '--remote', '--json', '--command', statements.join(' ')], { encoding: 'utf8' });
const results = JSON.parse(out).flatMap((r) => r.results || []);
if (!results.some((r) => r.found === 1)) {
  console.error(`No household is called "${u.username}".`);
  process.exit(1);
}
console.log(`Household "${u.username}": the password is now  ${temp}`);
console.log('They will be asked to choose a new one when they sign in. Every device has been signed out.');
