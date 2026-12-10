import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapSubscriptionStatus, hasLiveSubscription, isBillingStripeStatus } from '../lib/subscription-status.ts';

test('cancel_at_period_end maps to canceling, else Stripe status', () => {
  assert.equal(mapSubscriptionStatus({ status: 'active', cancel_at_period_end: true }), 'canceling');
  assert.equal(mapSubscriptionStatus({ status: 'active', cancel_at_period_end: false }), 'active');
  assert.equal(mapSubscriptionStatus({ status: 'past_due' }), 'past_due');
});

test('active/canceling/past_due block a new subscription; free does not', () => {
  for (const s of ['active', 'canceling', 'past_due']) assert.equal(hasLiveSubscription(s), true);
  for (const s of ['free', null, undefined, 'canceled']) assert.equal(hasLiveSubscription(s), false);
});

test('billing Stripe statuses', () => {
  assert.equal(isBillingStripeStatus('active'), true);
  assert.equal(isBillingStripeStatus('canceled'), false);
  assert.equal(isBillingStripeStatus('incomplete_expired'), false);
});
