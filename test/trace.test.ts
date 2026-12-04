import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bombadilTrace } from '../src/trace.ts';
import { row, tmp, writeTrace, type TraceEndRecord } from './helpers.ts';

// test/fixtures/fake-bombadil.mjs answers `bombadil trace` as Bombadil does, over writeTrace's rows:
// as 0.8 does, and, when the trace ends with an end record, as the release after it does.
const bin = fileURLToPath(new URL('./fixtures/fake-bombadil.mjs', import.meta.url));

const traceOf = (n: number, end?: TraceEndRecord) => {
  const file = join(tmp(), 'trace.bin');
  writeTrace(file, Array.from({ length: n }, (_, i) => row(i, `/p/${i}`, i === 0 ? null : 'Wait')), end);
  return file;
};

const crashed: TraceEndRecord = {
  action: { Click: { fingerprint: { tag: 'button', text_content: 'Pay' }, point: { x: 1, y: 2 } } },
  action_template_key: null,
  error: { kind: 'failed', message: 'the page under test crashed (status crashed, error code 5)' },
};

test('bombadilTrace: every state in order, a chunk per call, however the chunks fall', () => {
  for (const n of [0, 1, 4, 5]) {
    const states = [...bombadilTrace(bin, 2).states(traceOf(n))];
    assert.deepEqual(states.map((s) => s.index), Array.from({ length: n }, (_, i) => i), `${n} states`);
    if (n) assert.equal(states.at(-1)!.state.url, `http://127.0.0.1:5199/p/${n - 1}`);
  }
});

test('bombadilTrace: the screenshots asked for, written into the folder', () => {
  const file = traceOf(6);
  const dir = join(tmp(), 'screenshots');
  const files = bombadilTrace(bin).screenshots(file, dir, [2, 4]);
  assert.deepEqual([...files.keys()], [2, 4]);
  for (const f of files.values()) assert.ok(f.startsWith(dir) && existsSync(f), f);
  // Asked again, the files already there come back too.
  assert.deepEqual(bombadilTrace(bin).screenshots(file, dir, [2, 4]), files);
  assert.equal(bombadilTrace(bin).screenshots(file, dir, []).size, 0);
});

test('bombadilTrace: a trace it cannot read is an error, not an empty run', () => {
  assert.throws(() => [...bombadilTrace(bin).states(join(tmp(), 'missing.bin'))], /bombadil trace .* failed/);
});

test('bombadilTrace: a trace from 0.8 has no end', () => {
  const ends: unknown[] = [];
  const states = [...bombadilTrace(bin, 2).states(traceOf(3), (e) => ends.push(e))];
  assert.equal(states.length, 3);
  assert.deepEqual(ends, []);
});

test('bombadilTrace: how the run ended, read off the last line and never taken for a state', () => {
  for (const n of [0, 1, 2, 3, 4, 5]) {
    for (const chunk of [1, 2, 3, 1000]) {
      const ends: unknown[] = [];
      const states = [...bombadilTrace(bin, chunk).states(traceOf(n, crashed), (e) => ends.push(e))];
      const at = `${n} states, chunks of ${chunk}`;
      assert.deepEqual(states.map((s) => s.index), Array.from({ length: n }, (_, i) => i), at);
      assert.deepEqual(ends, [{ kind: 'failed', message: crashed.error.message, action: crashed.action }], at);
    }
  }
});

test('bombadilTrace: an end without a message or an action', () => {
  const ends: unknown[] = [];
  [...bombadilTrace(bin).states(traceOf(2, { action: null, action_template_key: null, error: { kind: 'time_limit' } }), (e) => ends.push(e))];
  assert.deepEqual(ends, [{ kind: 'time_limit', action: null }]);
});
