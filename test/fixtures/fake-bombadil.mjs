#!/usr/bin/env node
// `bombadil trace --json [--state A..B] [--screenshots DIR] FILE`, the way
// Bombadil answers it, over a trace written by test/helpers.ts writeTrace
// (one JSON row per line) instead of the binary format. Enough for the kit's
// bombadilTrace (src/trace.ts) to run against.
//
// A trace whose last line is an end record ({action, error}) is answered as
// Bombadil after 0.8 does (antithesishq/bombadil#496, lib/bombadil-cli/src/trace.rs
// show_into): when the range runs past the last state, the end record is
// printed after the states, and that before the "no state" error, if any.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
if (args[0] !== 'trace' || !args.includes('--json')) {
  console.error(`fake bombadil: only \`trace --json\`, not ${args.join(' ')}`);
  process.exit(1);
}
const opt = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : undefined);
const file = args.at(-1);
const lines = readFileSync(file, 'utf8').split('\n').filter((l) => l.trim() !== '').map((l) => JSON.parse(l));
const end = lines.at(-1) && 'error' in lines.at(-1) ? lines.at(-1) : null;
const rows = end ? lines.slice(0, -1) : lines;
const [lo, hi] = (opt('--state') ?? '0..').split('..').map((n, i) => (n === '' ? [0, Infinity][i] : Number(n)));
const dir = opt('--screenshots');
if (dir) mkdirSync(dir, { recursive: true });
const out = [];
for (let i = lo; i < Math.min(hi, rows.length); i++) {
  const line = { index: i, metadata: rows[i], payload_bytes: 0 };
  if (dir) {
    const shot = rows[i].state.screenshot ? join(dir, `${i}.jpeg`) : null;
    if (shot) writeFileSync(shot, 'jpeg');
    line.screenshot_file = shot;
  }
  out.push(JSON.stringify(line));
}
// Bombadil stops at the range's end without reading on, so it only sees the
// end record when the range runs past the last state.
if (end && hi > rows.length) out.push(JSON.stringify(end));
if (out.length) process.stdout.write(out.join('\n') + '\n');
if (lo >= rows.length) {
  console.error(`Error: no state ${lo} in a trace of ${rows.length} states`);
  process.exit(1);
}
