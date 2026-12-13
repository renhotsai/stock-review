import { test } from 'node:test';
import assert from 'node:assert/strict';
import { formatLog } from '../lib/logger.ts';

test('one JSON line with level/event/ts and error stack', () => {
  const line = formatLog('error', 'route_error', { route: 'GET /api/x' }, new Error('boom'));
  assert.equal(line.includes('\n') && line.trim().split('\n').length > 1, false);
  const o = JSON.parse(line);
  assert.equal(o.level, 'error');
  assert.equal(o.event, 'route_error');
  assert.equal(o.route, 'GET /api/x');
  assert.equal(o.error.message, 'boom');
  assert.match(o.error.stack, /boom/);
  assert.ok(!Number.isNaN(Date.parse(o.ts)));
});

test('sensitive keys are redacted, nested too; non-Error throws are kept', () => {
  const o = JSON.parse(formatLog('warn', 'x', { token: 'abc', nested: { Authorization: 'Bearer z', ok: 1 }, email: 'a@b.c' }, 'str'));
  assert.equal(o.token, '[redacted]');
  assert.equal(o.nested.Authorization, '[redacted]');
  assert.equal(o.nested.ok, 1);
  assert.equal(o.email, '[redacted]');
  assert.equal(o.error.message, 'str');
});

test('never throws; deep secrets, emails, causes and reserved keys handled', () => {
  const circ = {}; circ.self = circ;
  assert.doesNotThrow(() => JSON.parse(formatLog('error', 'x', { circ, n: 10n })));
  const bad = { get boom() { throw new Error('x'); } };
  assert.equal(JSON.parse(formatLog('error', 'x', bad)).logError, true);
  const o = JSON.parse(formatLog('info', 'x', { level: 'debug', a: { b: { c: { d: { token: 't' } } } } }, new Error('bad user@example.com', { cause: new Error('inner') })));
  assert.equal(o.level, 'info');
  assert.equal(o.a.b.c.d, '[truncated]');
  assert.ok(!JSON.stringify(o).includes('user@example.com'));
  assert.equal(o.error.cause.message, 'inner');
});
