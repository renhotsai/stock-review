import { sql } from '@/lib/db';
import { getLockedStockIds } from '@/lib/subscription-config';

/** Ids of this user's stocks that are locked because they exceed the plan limit. */
export async function getLockedIdsForUser(userId: number, subscriptionStatus?: string | null): Promise<Set<number>> {
  let status = subscriptionStatus;
  if (status === undefined) {
    const [u] = await sql`SELECT subscription_status FROM users WHERE id = ${userId}`;
    status = u?.subscription_status as string | null;
  }
  const rows = await sql`SELECT id FROM stocks WHERE user_id = ${userId}`;
  return getLockedStockIds(rows.map(r => Number(r.id)), status);
}
