export const FREE_STOCK_LIMIT = 3;
export const PRO_STOCK_LIMIT = 10;

export function getStockLimit(subscriptionStatus: string | null | undefined): number {
  // canceling status retains Pro limit until the billing period ends
  return (subscriptionStatus === 'active' || subscriptionStatus === 'canceling')
    ? PRO_STOCK_LIMIT
    : FREE_STOCK_LIMIT;
}

/** After a downgrade, only the oldest `limit` stocks (by id) stay active; the rest are locked, never deleted (#35). */
export function getLockedStockIds(ids: number[], subscriptionStatus: string | null | undefined): Set<number> {
  const sorted = [...ids].sort((a, b) => a - b);
  return new Set(sorted.slice(getStockLimit(subscriptionStatus)));
}
