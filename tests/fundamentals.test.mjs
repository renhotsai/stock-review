// Run with: npm test  (Node 22.18+ strips TypeScript types natively)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildValuationInputs, trailingTwelveMonthDividend } from '../lib/fundamentals.ts';

const today = new Date('2026-12-09T00:00:00Z');

test('EPS / BVPS / dividend come from FMP ratios-ttm with the statement date', () => {
  const r = buildValuationInputs(
    { netIncomePerShareTTM: 7.4931, bookValuePerShareTTM: '4.9325', dividendPerShareTTM: 1.03 },
    { date: '2026-09-26', period: 'Q4', fiscalYear: '2026' },
    [],
    today,
  );
  assert.equal(r.eps, 7.4931);
  assert.equal(r.bvps, 4.9325);
  assert.equal(r.dividend, 1.03);
  assert.equal(r.asOf, '2026-09-26');
  assert.equal(r.period, 'FY2026 Q4');
  assert.equal(r.epsSource, 'FMP');
  assert.equal(r.dividendSource, 'FMP');
});

test('no FMP data → nulls ("no data"), nothing invented', () => {
  const r = buildValuationInputs(null, null, [], today);
  assert.deepEqual(
    [r.eps, r.bvps, r.dividend, r.asOf, r.period, r.epsSource, r.bvpsSource, r.dividendSource],
    [null, null, null, null, null, null, null, null],
  );
});

test('dividend falls back to Yahoo trailing-12-month payments when FMP has none', () => {
  const divs = [
    { date: '2025-11-28', amount: 0.51 }, // older than 12 months → excluded
    { date: '2026-03-14', amount: 0.51 },
    { date: '2026-06-13', amount: 0.53 },
    { date: '2026-09-12', amount: 0.53 },
    { date: '2026-11-28', amount: 0.53 },
  ];
  const r = buildValuationInputs({ dividendPerShareTTM: 0 }, null, divs, today);
  assert.equal(r.dividend, 2.1);
  assert.equal(r.dividendSource, 'Yahoo Finance');
  assert.equal(r.asOf, null); // no FMP EPS/BVPS → no statement date claimed
});

test('FMP 0 dividend and no Yahoo payments → 0 from FMP (non-payer)', () => {
  const r = buildValuationInputs({ netIncomePerShareTTM: 2, dividendPerShareTTM: 0 }, { date: '2026-06-30', period: 'FY', fiscalYear: '2026' }, [], today);
  assert.equal(r.dividend, 0);
  assert.equal(r.dividendSource, 'FMP');
  assert.equal(r.period, 'FY2026');
});

test('trailingTwelveMonthDividend ignores future and old records', () => {
  assert.equal(trailingTwelveMonthDividend([{ date: '2027-01-01', amount: 1 }], today), null);
  assert.equal(trailingTwelveMonthDividend([{ date: '2026-12-01', amount: 1 }], today), 1);
});
