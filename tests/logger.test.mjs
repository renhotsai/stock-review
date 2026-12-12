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
