import { NextResponse } from 'next/server';
import { auth } from '@/auth';
import { stripe, isStaleCustomer } from '@/lib/stripe';
import { sql } from '@/lib/db';
import { hasLiveSubscription, isBillingStripeStatus } from '@/lib/subscription-status';

function getAppUrl(request: Request): string {
  if (process.env.NEXT_PUBLIC_APP_URL) return process.env.NEXT_PUBLIC_APP_URL;
  // Auto-detect from request headers (works on Vercel)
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
    const { type } = await request.json() as { type: 'subscription' | 'donation' };

    if (type === 'subscription' && !process.env.STRIPE_SUBSCRIPTION_PRICE_ID) {
      return NextResponse.json({ error: 'Subscription not configured (STRIPE_SUBSCRIPTION_PRICE_ID missing)' }, { status: 503 });
    }
    if (type === 'donation' && !process.env.STRIPE_DONATION_PRICE_ID) {
      return NextResponse.json({ error: 'Donation not configured (STRIPE_DONATION_PRICE_ID missing)' }, { status: 503 });
    }

    // Get or create Stripe customer
    const [user] = await sql`SELECT email, stripe_customer_id, subscription_status FROM users WHERE id = ${userId}`;
    let customerId = user?.stripe_customer_id as string | null;

    // A customer id from the other Stripe mode (test vs live) breaks checkout: recreate it.
    if (customerId && (await isStaleCustomer(customerId))) {
      customerId = null;
    }

    // New or reset customer: any stored subscription belonged to the old id, so clear it.
    if (!customerId) {
      const customer = await stripe.customers.create({
        email: user.email as string,
        metadata: { userId: String(userId) },
      });
      customerId = customer.id;
      await sql`UPDATE users SET stripe_customer_id = ${customerId}, stripe_subscription_id = NULL, subscription_status = 'free' WHERE id = ${userId}`;
      user.subscription_status = 'free';
    }

    const appUrl = getAppUrl(request);

    if (type === 'subscription') {
      // Never open a second subscription: send already-subscribed users to the Billing Portal (#31).
      let alreadySubscribed = hasLiveSubscription(user?.subscription_status as string | null);
      if (!alreadySubscribed) {
        const subs = await stripe.subscriptions.list({ customer: customerId, status: 'all', limit: 10 });
        alreadySubscribed = subs.data.some(s => isBillingStripeStatus(s.status));
      }
      if (alreadySubscribed) {
        const portal = await stripe.billingPortal.sessions.create({ customer: customerId, return_url: `${appUrl}/pricing` });
        return NextResponse.json({ error: 'Already subscribed', url: portal.url }, { status: 409 });
      }
      const checkoutSession = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'subscription',
        currency: 'cad',
        line_items: [{ price: process.env.STRIPE_SUBSCRIPTION_PRICE_ID!, quantity: 1 }],
        success_url: `${appUrl}/?subscribed=1`,
        cancel_url: `${appUrl}/pricing`,
        metadata: { userId: String(userId) },
      });
      return NextResponse.json({ url: checkoutSession.url });
    }

    if (type === 'donation') {
      const checkoutSession = await stripe.checkout.sessions.create({
        customer: customerId,
        mode: 'payment',
        currency: 'cad',
        line_items: [{ price: process.env.STRIPE_DONATION_PRICE_ID!, quantity: 1 }],
        success_url: `${appUrl}/?donated=1`,
        cancel_url: `${appUrl}/pricing`,
        metadata: { userId: String(userId) },
      });
      return NextResponse.json({ url: checkoutSession.url });
    }

    return NextResponse.json({ error: 'Invalid type' }, { status: 400 });
  } catch (error) {
    console.error('POST /api/stripe/create-checkout error:', error);
    const message = error instanceof Error ? error.message : 'Failed to create checkout session';
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
