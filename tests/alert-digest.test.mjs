import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildDigestHtml } from '../lib/alert-digest.ts';

const mk = (id, symbol, name = null) => ({ id, symbol, name, currentPrice: 90, entryPrice: 100, reviewPrice: null, type: null });

test('one email holds a card + app link per stock', () => {
  const html = buildDigestHtml([mk(1, 'O'), mk(2, 'NVDA')], 'https://app.test');
  assert.match(html, /2 檔股票/);
  assert.match(html, /https:\/\/app\.test\/stocks\/1"/);
  assert.match(html, /https:\/\/app\.test\/stocks\/2"/);
  assert.match(html, /低於合理價 10\.0%/);
});

test('names are HTML-escaped', () => {
  assert.doesNotMatch(buildDigestHtml([mk(1, 'X', '<b>x</b>')], 'https://a'), /<b>x/);
});
