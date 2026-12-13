import { timingSafeEqual } from 'crypto';

// Constant-time check of `Authorization: Bearer <secret>`; false when secret is unset/empty (fail closed).
export function isBearerAuthorized(authHeader: string | null, secret: string | undefined): boolean {
  if (!secret) return false;
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authHeader ?? '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}
