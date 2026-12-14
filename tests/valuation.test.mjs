// Run with: npm test  (Node 22.18+ strips TypeScript types natively)
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { calculateValuation, calculateScore, getPriceStatus, getFairBandUpper } from '../lib/valuation.ts';

const brkb = { type: 'Asset', bvps: 260, discount_factor: 1.2 };

test('Asset: fair = BVPS × multiplier, review = pure BVPS (BRK.B 1.2×)', () => {
  const { fairValue, reviewValue } = calculateValuation(brkb);
  assert.ok(Math.abs(fairValue - 312) < 1e-9);
  assert.equal(reviewValue, 260);
});

test('Asset multiplier > 1: buy point stays at fair, no yellow band', () => {
  const { fairValue, reviewValue } = calculateValuation(brkb);
  assert.equal(getPriceStatus(250, fairValue, reviewValue), 'undervalued');
  assert.equal(getPriceStatus(280, fairValue, reviewValue), 'undervalued');
  assert.equal(getPriceStatus(312, fairValue, reviewValue), 'undervalued');
  assert.equal(getPriceStatus(313, fairValue, reviewValue), 'overvalued');
  assert.equal(getFairBandUpper(fairValue, reviewValue), fairValue);
});

test('Asset multiplier < 1: three bands as in Sheets', () => {
  const { fairValue, reviewValue } = calculateValuation({ type: 'Asset', bvps: 100, discount_factor: 0.8 });
  assert.equal(getPriceStatus(80, fairValue, reviewValue), 'undervalued');
  assert.equal(getPriceStatus(90, fairValue, reviewValue), 'fair');
  assert.equal(getPriceStatus(101, fairValue, reviewValue), 'overvalued');
  assert.equal(getFairBandUpper(fairValue, reviewValue), 100);
});

test('Growth and Dividends bands unchanged', () => {
  const g = calculateValuation({ type: 'Growth', eps_value: 10, growth_rate: 10 });
  assert.equal(g.fairValue, 100);
  assert.equal(g.reviewValue, 120);
  assert.equal(getPriceStatus(110, g.fairValue, g.reviewValue), 'fair');
  const d = calculateValuation({ type: 'Dividends', expected_dividend: 2, dividend_return_rate: 0.04 });
  assert.equal(d.fairValue, 50);
  assert.equal(d.reviewValue, 75);
  assert.equal(getPriceStatus(76, d.fairValue, d.reviewValue), 'overvalued');
});

test('unknown when price or fair value missing', () => {
  assert.equal(getPriceStatus(null, 100, 120), 'unknown');
  assert.equal(getPriceStatus(100, null, null), 'unknown');
});

test('Asset: missing BVPS multiplier defaults to 1 (fair = book value)', () => {
  const { fairValue, reviewValue } = calculateValuation({ type: 'Asset', bvps: 100, discount_factor: null });
  assert.equal(fairValue, 100);
  assert.equal(reviewValue, 100);
});

test('Growth: fair = EPS × PE multiple (growth_rate stores PE), review = fair × 1.2', () => {
  const { fairValue, reviewValue } = calculateValuation({ type: 'Growth', eps_value: 4, growth_rate: 25.45 });
  assert.ok(Math.abs(fairValue - 101.8) < 1e-9);
  assert.ok(Math.abs(reviewValue - 122.16) < 1e-9);
});

test('calculateScore: empty = 0, max-good profile = 8.5, per-option points', () => {
  assert.equal(calculateScore({}), 0);
  assert.equal(calculateScore({ eps: 'YES', fcf: 'YES', roe: 'YES', int_cov: 'ABOVE_10', moat: 'TWO_MOATS',
    net_margin: 'ABOVE_20', has_dividends: 'YES', policy: 'YES', tech_risk: 'LOW', mgmt_risk: 'LOW' }), 8.5);
  assert.equal(calculateScore({ int_cov: 'ABOVE_4' }), 0.5);
  assert.equal(calculateScore({ int_cov: 'NO_DEBT' }), 1);
  assert.equal(calculateScore({ moat: 'ONE_MOAT' }), 0.5);
  assert.equal(calculateScore({ net_margin: 'INCREASING' }), 0.5);
  assert.equal(calculateScore({ eps: 'YES', tech_risk: 'HIGH' }), 0.5);
});

test('calculateScore: clamps to 0 (risks cannot go negative)', () => {
  assert.equal(calculateScore({ tech_risk: 'HIGH', mgmt_risk: 'HIGH' }), 0);
});
