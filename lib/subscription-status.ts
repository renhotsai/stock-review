// Pure helpers so billing rules are unit-testable without Stripe/DB.

/** Map a Stripe subscription to users.subscription_status. */
export function mapSubscriptionStatus(sub: { status: string; cancel_at_period_end?: boolean | null }): string {
  return sub.cancel_at_period_end === true ? 'canceling' : sub.status;
}

/** DB states in which a new subscription checkout must be refused (send to Billing Portal). */
export function hasLiveSubscription(dbStatus: string | null | undefined): boolean {
  return dbStatus === 'active' || dbStatus === 'canceling' || dbStatus === 'past_due';
}

/** Stripe subscription statuses that still bill the customer. */
export function isBillingStripeStatus(status: string): boolean {
  return ['active', 'trialing', 'past_due', 'unpaid'].includes(status);
}
