import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aggregateAnnualDividends, calculateCAGR, calculateDividendGrowthRates, detectFrequency } from '../lib/dividend-utils.ts';

const q = (year, amount, n = 4) => Array.from({ length: n }, () => ({ year, amount }));

test('aggregates per year, sorted', () => {
  const r = aggregateAnnualDividends([...q(2023, 1), ...q(2022, 0.5)]);
  assert.deepEqual(r, [{ year: 2022, total: 2, count: 4 }, { year: 2023, total: 4, count: 4 }]);
});

test('CAGR: 1 -> 2 over 1 year is 100%; missing baseline or <2 years is null', () => {
  const recs = [...q(2022, 0.25), ...q(2023, 0.5)];
  assert.ok(Math.abs(calculateCAGR(recs, 1) - 1) < 1e-9);
  assert.equal(calculateCAGR(recs, 5), null);
  assert.equal(calculateCAGR(q(2023, 1), 1), null);
});

test('YoY growth: first year null, zero previous total null', () => {
  const g = calculateDividendGrowthRates([...q(2021, 0), ...q(2022, 1), ...q(2023, 2)]);
  assert.equal(g[0].growthRate, null);
  assert.equal(g[1].growthRate, null);
  assert.equal(g[2].growthRate, 1);
});

test('frequency detection', () => {
  assert.equal(detectFrequency([]), 'irregular');
  assert.equal(detectFrequency(q(2023, 1, 12)), 'monthly');
  assert.equal(detectFrequency(q(2023, 1, 4)), 'quarterly');
  assert.equal(detectFrequency(q(2023, 1, 2)), 'semi-annual');
  assert.equal(detectFrequency(q(2023, 1, 1)), 'annual');
});
