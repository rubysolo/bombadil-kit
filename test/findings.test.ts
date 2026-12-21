import { test } from 'node:test';
import assert from 'node:assert/strict';
import { describeAction, detailKey, detailText, findingId, routeTemplate } from '../src/report/findings.ts';
import { readRun } from '../src/report/runs.ts';
import { always, calling, fakeTrace, reaching, ending, rendering, row, timedOut, tmp, writeRun } from './helpers.ts';

test('routeTemplate prefers a known route pattern', () => {
  const known = ['/orders/:orderNumber/prepare-store', '/login'];
  assert.equal(routeTemplate('http://h/orders/ACTIVE-STORE/prepare-store#', known), '/orders/:orderNumber/prepare-store');
  assert.equal(routeTemplate('http://h/login?next=1', known), '/login');
});

test('routeTemplate falls back to replacing ids and order numbers', () => {
  assert.equal(routeTemplate('http://h/orders/1187/store', []), '/orders/:id/store');
  assert.equal(routeTemplate('http://h/orders/ORD12345', []), '/orders/:id');
  assert.equal(routeTemplate('http://h/orders/ACTIVE-STORE/team-detail#', []), '/orders/:id/team-detail');
  assert.equal(routeTemplate('http://h/users/3f9c2a10-7b1e-4c2d-9a51-0e8f6b7c2d11', []), '/users/:id');
  assert.equal(routeTemplate('http://h/API/orders', []), '/API/orders');
  assert.equal(routeTemplate('http://h/', []), '/');
});

test('detailKey takes the first string in the snapshots, with digits blurred', () => {
  assert.equal(
    detailKey([{ name: 'freshFailedWrite', value: 'PUT /orders/1187/store → 422' }]),
    'PUT /orders/#/store → #',
  );
  assert.equal(
    detailKey([
      { name: 'faultInFlight', value: false },
      { name: 'consoleErrors', value: [['Warning: Maximum update depth exceeded.', 'x']] },
    ]),
    'Warning: Maximum update depth exceeded.',
  );
  // Only the message line: a stack the app appends (fuzz mode) must not split
  // one bug's id from its history, or change when the code moves a line.
  assert.equal(
    detailKey([{ name: 'consoleErrors', value: [['Warning: Maximum update depth exceeded.\n    at Looper (/src/pages/X.tsx:17:45)']] }]),
    'Warning: Maximum update depth exceeded.',
  );
  // A number (overflow px) is a measurement, not an identity.
  assert.equal(detailKey([{ name: 'horizontalOverflow', value: 76 }]), '');
});

// Issue #43: one bug, one key, whatever records the seed generated.
const keyOf = (message: string) => detailKey([{ name: 'uncaughtExceptions', value: message }]);

test('detailKey: the nightly and a PR seed name one bug the same, whatever the record in the message', () => {
  const nightly = 'A non-serializable value was detected in the state, in the path: `api.queries.getOrderInvoice({"orderNumber":"HISTORY-IN-TRANSIT","type":"final"}).data`. Take a look';
  const pr = 'A non-serializable value was detected in the state, in the path: `api.queries.getOrderInvoice({"orderNumber":"HFQKFREHUM","type":"preliminary"}).data`. Take a look';
  assert.equal(keyOf(nightly), keyOf(pr));
  assert.match(keyOf(nightly), /getOrderInvoice\(…\)\.data/);
});

test('detailKey: an RTK cache key drops its argument, object, array or string; an empty call stays', () => {
  assert.equal(keyOf('in api.queries.getOrder("HFQKFREHUM").data'), 'in api.queries.getOrder(…).data');
  assert.equal(keyOf('in api.queries.search([1,2]).data'), 'in api.queries.search(…).data');
  assert.equal(keyOf('in api.queries.products(undefined).data'), 'in api.queries.products(undefined).data');
  assert.equal(keyOf('render() failed'), 'render() failed');
});

test('detailKey: record ids in the message blur as they do in paths', () => {
  // The same rule as routes: upper-case slugs, upper case with digits, UUIDs, long mixed ids.
  assert.equal(keyOf('Order TEST-BASIC-ORDER not found'), keyOf('Order ACTIVE-STORE not found'));
  assert.equal(keyOf('Order ORD12345 not found'), keyOf('Order P7 not found'));
  assert.equal(keyOf('no user 3f9c2a10-7b1e-4c2d-9a51-0e8f6b7c2d11'), keyOf('no user 0e8f6b7c-2d11-4c2d-9a51-3f9c2a107b1e'));
  assert.equal(keyOf('GET /orders/HISTORY-IN-TRANSIT/invoice → 500'), 'GET /orders/#/invoice → #');
  // Error kinds and words stay: they tell bugs apart.
  assert.notEqual(keyOf('request failed: FETCH_ERROR'), keyOf('request failed: TIMEOUT_ERROR'));
  assert.equal(keyOf('TypeError: Cannot read properties of undefined (reading "API")'), 'TypeError: Cannot read properties of undefined (reading "API")');
});

test('detailText keeps a message and the stack the app appended under it', () => {
  const message = 'Warning: Maximum update depth exceeded. ' + 'x'.repeat(200);
  const frames = Array.from({ length: 8 }, (_, i) => `    at fn${i} (http://h/node_modules/.vite/deps/lib.js:${i}:1)`);
  const text = detailText([{ name: 'consoleErrors', value: [[[message, ...frames].join('\n')]] }]);
  assert.ok(text.endsWith('lib.js:7:1)'), 'every frame survives');
});

test('findingId is stable and short', () => {
  const a = findingId('web', 'spinnersSettle', '/cart', '');
  assert.match(a, /^F-[0-9a-f]{6}$/);
  assert.equal(a, findingId('web', 'spinnersSettle', '/cart', ''));
  assert.notEqual(a, findingId('admin', 'spinnersSettle', '/cart', ''));
});

test('describeAction gives a short human line for each action kind', () => {
  assert.equal(describeAction(null), 'start');
  assert.equal(describeAction('Back'), 'back');
  assert.equal(
    describeAction({ Click: { fingerprint: { tag: 'button', text_content: 'SIGN IN' }, point: { x: 1, y: 2 } } }),
    'click button "SIGN IN"',
  );
  assert.equal(describeAction({ Click: { fingerprint: { tag: 'input', name_attr: 'email' }, point: { x: 1, y: 2 } } }), 'click input[name=email]');
  assert.equal(describeAction({ Custom: { name: 'fillPlausible', arguments: [2] } }), 'fillPlausible(2)');
  assert.equal(describeAction({ Custom: { name: 'visit', arguments: ['/orders'] } }), 'visit("/orders")');
  assert.equal(describeAction({ TypeText: { text: 'abc' } }), 'type 3 chars');
  assert.equal(describeAction({ PressKey: { code: 13 } }), 'press key 13');
});

test('describeAction: Bombadil 0.9 scrolls by a delta, hovers, and presses keys with modifiers', () => {
  const origin = { x: 195, y: 414.5 };
  assert.equal(describeAction({ Scroll: { origin, delta: { x: 0, y: 422.4 } } }), 'scroll down 422px');
  assert.equal(describeAction({ Scroll: { origin, delta: { x: 0, y: -80 } } }), 'scroll up 80px');
  assert.equal(describeAction({ Scroll: { origin, delta: { x: 388.15, y: 0 } } }), 'scroll right 388px');
  assert.equal(describeAction({ Scroll: { origin, delta: { x: -12, y: 30 } } }), 'scroll down 30px, left 12px');
  assert.equal(describeAction({ Hover: { fingerprint: { tag: 'a', text_content: 'Reviews' }, point: origin } }), 'hover a "Reviews"');
  assert.equal(describeAction({ PressKey: { code: 65, ctrl: true, shift: true } }), 'press key ctrl+shift+65');
  assert.equal(describeAction({ PressKey: { code: 13, meta: false } }), 'press key 13');
});

test('describeAction: traces from before 0.9 scroll up and down', () => {
  assert.equal(describeAction({ ScrollDown: { distance: 422 } }), 'scroll down 422px');
  assert.equal(describeAction({ ScrollUp: { distance: 10.6 } }), 'scroll up 11px');
});

test('readRun groups repeated violations of one bug into one finding', () => {
  const root = tmp();
  const write = (i: number) => timedOut('failedWritesAreShown', [{ name: 'freshFailedWrite', value: `PUT /orders/11${i}/store → 422` }]);
  const dir = writeRun(root, {
    id: 'r1',
    rows: [
      row(0, '/login', null),
      row(1, '/dashboard', { Click: { fingerprint: { tag: 'button', text_content: 'SIGN IN' } } }),
      row(2, '/orders/ACTIVE-STORE/prepare-store', { Click: { fingerprint: { tag: 'a', text_content: 'PREPARE' } } }),
      row(3, '/orders/ACTIVE-STORE/prepare-store', 'Wait', [write(1)]),
      row(4, '/orders/ACTIVE-STORE/prepare-store', 'Wait', [write(2)]),
      row(5, '/login', 'Back', [always('noHorizontalOverflow', [{ name: 'horizontalOverflow', value: 76 }])]),
    ],
  });

  const run = readRun(dir, ['/orders/:orderNumber/prepare-store', '/login', '/dashboard'], fakeTrace);
  assert.equal(run.meta.project, 'web');
  assert.equal(run.actions, 5);
  assert.deepEqual(run.routes, { '/login': 2, '/dashboard': 1, '/orders/:orderNumber/prepare-store': 3 });
  assert.equal(run.findings.length, 2);

  const write1 = run.findings.find((f) => f.property === 'failedWritesAreShown')!;
  assert.equal(write1.route, '/orders/:orderNumber/prepare-store');
  assert.equal(write1.detail, 'PUT /orders/#/store → #');
  assert.equal(write1.count, 2);
  assert.equal(write1.summary, 'PUT /orders/111/store → 422');
  // The actions that led to the first violation, oldest first, ending with it.
  assert.deepEqual(write1.steps.map((s) => s.action), ['start', 'click button "SIGN IN"', 'click a "PREPARE"', 'wait']);
  assert.equal(write1.frames.length, 3);
  assert.ok(write1.frames.at(-1)!.endsWith('.jpeg'));

  const overflow = run.findings.find((f) => f.property === 'noHorizontalOverflow')!;
  assert.equal(overflow.detail, '');
  assert.equal(overflow.route, '/login');
});

test('readRun collects every source file the run rendered', () => {
  const dir = writeRun(tmp(), {
    id: 'r1',
    flow: 'deposit',
    rows: [
      rendering(row(0, '/login', null), ['apps/a/src/App.tsx', 'apps/a/src/pages/Login.tsx']),
      rendering(row(1, '/dashboard', 'Wait'), []),
      rendering(row(2, '/dashboard', 'Wait'), ['apps/a/src/pages/Dashboard.tsx', 'apps/a/src/App.tsx']),
    ],
  });
  const run = readRun(dir, [], fakeTrace);
  assert.equal(run.meta.flow, 'deposit');
  assert.deepEqual(run.rendered, ['apps/a/src/App.tsx', 'apps/a/src/pages/Dashboard.tsx', 'apps/a/src/pages/Login.tsx']);
});

test('readRun counts the mock API calls per endpoint and outcome, with the variants seen and the inventory', () => {
  const inventory = [
    { key: 'OrderController.getOrder', variants: ['default', 'locked'] },
    { key: 'OrderController.save', variants: [] },
    { key: 'GET /orders/:orderNumber', variants: [] },
  ];
  const dir = writeRun(tmp(), {
    id: 'r1',
    rows: [
      calling(row(0, '/orders', null), [{ key: 'OrderController.getOrder', variant: 'locked', outcome: 'ok' }], inventory),
      calling(row(1, '/orders', 'Wait'), [
        { key: 'OrderController.getOrder', variant: 'default', outcome: 'slow' },
        { key: 'OrderController.getOrder', variant: 'locked', outcome: 'ok' },
        { key: 'GET /orders/1001', outcome: 'error' },
        { key: 'GET /orders/1002?full=1', outcome: 'ok' },
        { key: 'POST /carts/42/items', outcome: 'ok' },
      ]),
      row(2, '/orders', 'Wait'),
    ],
  });
  const run = readRun(dir, [], fakeTrace);
  assert.deepEqual(run.api, {
    calls: {
      'OrderController.getOrder': { ok: 2, slow: 1 },
      'GET /orders/:orderNumber': { error: 1, ok: 1 },
      'POST /carts/:id/items': { ok: 1 },
    },
    variants: { 'OrderController.getOrder': ['default', 'locked'] },
    inventory: { 'OrderController.getOrder': ['default', 'locked'], 'OrderController.save': [], 'GET /orders/:orderNumber': [] },
  });
});

test('readRun has no api for a spec without the api extractor', () => {
  const dir = writeRun(tmp(), { id: 'r1', rows: [row(0, '/login', null)] });
  assert.equal(readRun(dir, [], fakeTrace).api, undefined);
});

test('readRun counts the milestones reached, and reads the ones its flow expects from run.json', () => {
  const dir = writeRun(tmp(), {
    id: 'r1',
    flow: 'account-save',
    expected: ['saved', 'persisted'],
    rows: [
      reaching(row(0, '/my-account', null), []),
      reaching(row(1, '/my-account', 'Click'), ['saved']),
      reaching(row(2, '/my-account', 'Wait'), []),
      reaching(row(3, '/my-account', 'Click'), ['saved', 'signedOut']),
    ],
  });
  const run = readRun(dir, [], fakeTrace);
  assert.deepEqual(run.milestones, { saved: 2, signedOut: 1 });
  assert.deepEqual(run.meta.expected_milestones, ['saved', 'persisted']);
});

test('readRun has no milestones for a spec without the extractor; one that reached none has {}', () => {
  assert.equal(readRun(writeRun(tmp(), { id: 'r1', rows: [row(0, '/login', null)] }), [], fakeTrace).milestones, undefined);
  assert.deepEqual(readRun(writeRun(tmp(), { id: 'r1', rows: [reaching(row(0, '/login', null), [])] }), [], fakeTrace).milestones, {});
});

test('readRun counts how failed writes ended; a spec without writeOutcomes has none', () => {
  const dir = writeRun(tmp(), {
    id: 'r1',
    rows: [
      ending(row(0, '/profile', null), []),
      ending(row(1, '/profile', 'Click'), ['met']),
      ending(row(2, '/', 'Back'), ['dropped', 'dropped', 'bogus']),
      ending(row(3, '/profile', 'Click'), ['broken']),
    ],
  });
  assert.deepEqual(readRun(dir, [], fakeTrace).writes, { met: 1, broken: 1, dropped: 2 });
  assert.equal(readRun(writeRun(tmp(), { id: 'r2', rows: [row(0, '/login', null)] }), [], fakeTrace).writes, undefined);
});

test('readRun keeps how the run ended, and counts the last action though no state followed it', () => {
  const dir = writeRun(tmp(), {
    id: 'r1',
    rows: [row(0, '/cart', null), row(1, '/cart', 'Wait')],
    end: {
      action: { Click: { fingerprint: { tag: 'button', text_content: 'Pay' }, point: { x: 1, y: 2 } } },
      action_template_key: null,
      error: { kind: 'failed', message: 'the page under test crashed (status crashed, error code 5)' },
    },
  });
  const run = readRun(dir, [], fakeTrace);
  assert.deepEqual(run.end, { kind: 'failed', message: 'the page under test crashed (status crashed, error code 5)', action: 'click button "Pay"' });
  assert.equal(run.actions, 2);
});

test('readRun: an end with no action leaves the count; a trace from 0.8.0 has no end', () => {
  const ended = readRun(writeRun(tmp(), { id: 'r1', rows: [row(0, '/cart', null)], end: { action: null, action_template_key: null, error: { kind: 'time_limit' } } }), [], fakeTrace);
  assert.deepEqual(ended.end, { kind: 'time_limit' });
  assert.equal(ended.actions, 0);
  const old = readRun(writeRun(tmp(), { id: 'r1', rows: [row(0, '/cart', null)] }), [], fakeTrace);
  assert.ok(!('end' in old));
});
