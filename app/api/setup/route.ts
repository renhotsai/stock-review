import { NextResponse } from 'next/server';
import { setupDatabase } from '@/lib/db';
import { isBearerAuthorized } from '@/lib/bearer-auth';
import { logger } from '@/lib/logger';

// One-time migration endpoint (#18). Run after deployment:
//   curl -X POST -H "Authorization: Bearer $CRON_SECRET" https://<app>/api/setup
// Reuses CRON_SECRET; refuses to run when it is unset.
export async function POST(request: Request) {
  if (!isBearerAuthorized(request.headers.get('authorization'), process.env.CRON_SECRET)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }
  try {
    await setupDatabase();
    return NextResponse.json({ ok: true, message: 'Database schema is up to date.' });
  } catch (error) {
    logger.error('route_error', { route: 'POST /api/setup' }, error);
    return NextResponse.json({ ok: false, error: 'Setup failed' }, { status: 500 });
  }
}
