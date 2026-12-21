import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inFence, linkLeavesFence } from '../spec/fence.ts';

const FENCE = ['/products/*', '/cart', '/orders/*'];

test('inFence: exact paths and * prefixes', () => {
  assert.equal(inFence(FENCE, '/cart'), true);
  assert.equal(inFence(FENCE, '/products/1'), true);
  assert.equal(inFence(FENCE, '/orders/'), true);
  assert.equal(inFence(FENCE, '/cart/extra'), false);
  assert.equal(inFence(FENCE, '/checkout'), false);
  assert.equal(inFence(FENCE, '/'), false);
});

test('inFence: a query or hash on the path is ignored', () => {
  assert.equal(inFence(FENCE, '/cart?coupon=X'), true);
  assert.equal(inFence(FENCE, '/cart#top'), true);
  assert.equal(inFence(FENCE, '/checkout?from=/cart'), false);
});

test('inFence: no fence lets every path in', () => {
  assert.equal(inFence(null, '/anywhere'), true);
  assert.equal(inFence(undefined, '/anywhere'), true);
  assert.equal(inFence([], '/anywhere'), true);
});

const BASE = 'http://127.0.0.1:5199/cart';

test('linkLeavesFence: a same-origin link to a path outside the fence leaves it', () => {
  assert.equal(linkLeavesFence(FENCE, '/', BASE), true);
  assert.equal(linkLeavesFence(FENCE, '/reviews/2', BASE), true);
  assert.equal(linkLeavesFence(FENCE, 'http://127.0.0.1:5199/checkout', BASE), true);
  assert.equal(linkLeavesFence(FENCE, '../checkout', 'http://127.0.0.1:5199/products/1'), true);
  assert.equal(linkLeavesFence(FENCE, '//127.0.0.1:5199/', BASE), true);
});

test('linkLeavesFence: a link inside the fence, or to the same page, stays', () => {
  assert.equal(linkLeavesFence(FENCE, '/products/2', BASE), false);
  assert.equal(linkLeavesFence(FENCE, 'http://127.0.0.1:5199/orders/1001?x=1', BASE), false);
  assert.equal(linkLeavesFence(FENCE, '#top', BASE), false);
  assert.equal(linkLeavesFence(FENCE, '?coupon=X', BASE), false);
  assert.equal(linkLeavesFence(FENCE, '2', 'http://127.0.0.1:5199/products/1'), false);
  assert.equal(linkLeavesFence(FENCE, './../orders/./1', 'http://127.0.0.1:5199/products/1'), false);
});

test('linkLeavesFence: another origin leaves; what is not a page link stays', () => {
  assert.equal(linkLeavesFence(FENCE, 'https://example.com/cart', BASE), true);
  assert.equal(linkLeavesFence(FENCE, 'mailto:help@example.com', BASE), false);
  assert.equal(linkLeavesFence(FENCE, 'javascript:void(0)', BASE), false);
  assert.equal(linkLeavesFence(FENCE, null, BASE), false);
});

test('linkLeavesFence: no fence lets every same-origin link stay', () => {
  assert.equal(linkLeavesFence(null, '/anywhere', BASE), false);
  assert.equal(linkLeavesFence([], '/anywhere', BASE), false);
});

test('linkLeavesFence: needs no URL global (Bombadil runs generators in Boa, which has none)', () => {
  const saved = globalThis.URL;
  // @ts-expect-error: removed for the test, as Boa lacks it
  delete globalThis.URL;
  try {
    assert.equal(linkLeavesFence(FENCE, '/', BASE), true);
    assert.equal(linkLeavesFence(FENCE, '/products/2', BASE), false);
  } finally {
    globalThis.URL = saved;
  }
});
