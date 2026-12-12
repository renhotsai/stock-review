import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { stripe, isStaleCustomer } from '@/lib/stripe';
import { sql } from '@/lib/db';
import { logger } from '@/lib/logger';

function getAppUrl(request: Request): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? 'localhost:3000';
  const proto = request.headers.get('x-forwarded-proto') ?? 'https';
  return `${proto}://${host}`;
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const userId = Number(session.user.id);
    const [user] = await sql`SELECT stripe_customer_id FROM users WHERE id = ${userId}`;

    if (!user?.stripe_customer_id) {
      return NextResponse.json({ error: 'No Stripe customer found' }, { status: 404 });
    }

    if (await isStaleCustomer(user.stripe_customer_id as string)) {
      await sql`UPDATE users SET stripe_customer_id = NULL WHERE id = ${userId}`;
      return NextResponse.json({ error: 'No Stripe customer found' }, { status: 404 });
    }

    const appUrl = getAppUrl(request);
    const portalSession = await stripe.billingPortal.sessions.create({
      customer: user.stripe_customer_id as string,
      return_url: `${appUrl}/pricing`,
    });

    return NextResponse.json({ url: portalSession.url });
  } catch (error) {
    logger.error('route_error', { route: 'POST /api/stripe/create-portal' }, error);
    return NextResponse.json({ error: 'Failed to create portal session' }, { status: 500 });
  }
}
