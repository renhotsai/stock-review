import { test } from 'node:test';
import assert from 'node:assert/strict';
import { isBearerAuthorized } from '../lib/bearer-auth.ts';

test('accepts only the exact bearer secret', () => {
  assert.equal(isBearerAuthorized('Bearer s3cret', 's3cret'), true);
  assert.equal(isBearerAuthorized('Bearer wrong!', 's3cret'), false);
  assert.equal(isBearerAuthorized('Bearer s3cre', 's3cret'), false);
  assert.equal(isBearerAuthorized(null, 's3cret'), false);
});

test('fails closed when the secret is unset or empty', () => {
  assert.equal(isBearerAuthorized('Bearer undefined', undefined), false);
  assert.equal(isBearerAuthorized('Bearer ', ''), false);
});
