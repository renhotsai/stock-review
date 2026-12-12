export const FREE_STOCK_LIMIT = 3;
export const PRO_STOCK_LIMIT = 10;

export function getStockLimit(subscriptionStatus: string | null | undefined): number {
  // canceling keeps Pro until period end; past_due keeps Pro while Stripe retries the charge (#36).
  // Downgrade happens only when Stripe cancels (customer.subscription.deleted -> free).
  return (subscriptionStatus === 'active' || subscriptionStatus === 'canceling' || subscriptionStatus === 'past_due')
    ? PRO_STOCK_LIMIT
    : FREE_STOCK_LIMIT;
}

/** After a downgrade, only the oldest `limit` stocks (by id) stay active; the rest are locked, never deleted (#35). */
export function getLockedStockIds(ids: number[], subscriptionStatus: string | null | undefined): Set<number> {
  const sorted = [...ids].sort((a, b) => a - b);
  return new Set(sorted.slice(getStockLimit(subscriptionStatus)));
}
