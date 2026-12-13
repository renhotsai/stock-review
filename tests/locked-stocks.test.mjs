import { test } from 'node:test';
import assert from 'node:assert/strict';
import { getLockedStockIds } from '../lib/subscription-config.ts';

const ids = [9, 3, 7, 1, 5, 2, 4, 6, 8, 10]; // 10 stocks, unsorted

test('free: only the 3 oldest ids stay active', () => {
  assert.deepEqual([...getLockedStockIds(ids, 'free')].sort((a, b) => a - b), [4, 5, 6, 7, 8, 9, 10]);
});

test('active, canceling and past_due (Stripe retrying) keep all 10; null/canceled follow free', () => {
  for (const s of ['active', 'canceling', 'past_due']) assert.equal(getLockedStockIds(ids, s).size, 0);
  for (const s of [null, 'canceled', 'free']) assert.equal(getLockedStockIds(ids, s).size, 7);
});

test('at or under the limit nothing is locked', () => {
  assert.equal(getLockedStockIds([1, 2, 3], 'free').size, 0);
});
