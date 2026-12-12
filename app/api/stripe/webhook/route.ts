import { NextResponse } from 'next/server';
import { logger } from '@/lib/logger';
import { stripe } from '@/lib/stripe';
import { sql } from '@/lib/db';
import type Stripe from 'stripe';
import { mapSubscriptionStatus } from '@/lib/subscription-status';

export const runtime = 'nodejs';

// An UPDATE that matches no user means Stripe charged someone we can't find: make it loud (#30).
function warnIfNoUser(rows: unknown[], eventType: string, customerId: string) {
  if (rows.length === 0) logger.error('webhook_no_user', { route: 'stripe/webhook', eventType, customerId });
}

export async function POST(request: Request) {
  const startedAt = Date.now();
  const rawBody = await request.text();
  const sig = request.headers.get('stripe-signature');

  if (!sig) {
    return NextResponse.json({ error: 'Missing stripe-signature header' }, { status: 400 });
  }

  let event: Stripe.Event;
  try {
    event = stripe.webhooks.constructEvent(rawBody, sig, process.env.STRIPE_WEBHOOK_SECRET!);
  } catch (err) {
    logger.error('webhook_bad_signature', { route: 'stripe/webhook' }, err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  try {
    switch (event.type) {
      case 'customer.subscription.created':
      case 'customer.subscription.updated': {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = subscription.customer as string;

        const status = mapSubscriptionStatus(subscription);

        // current_period_end field (present in webhook payload regardless of API version)
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
        const rawSub = subscription as any;
        const periodEndTs: number | undefined = rawSub.current_period_end ?? rawSub.billing_cycle_anchor;
        const periodEnd = periodEndTs ? new Date(periodEndTs * 1000).toISOString() : null;

        const rows = await sql`
          UPDATE users
          SET subscription_status = ${status},
              stripe_subscription_id = ${subscription.id},
              subscription_period_end = ${periodEnd}
          WHERE stripe_customer_id = ${customerId}
          RETURNING id
        `;
        warnIfNoUser(rows, event.type, customerId);
        break;
      }

      case 'customer.subscription.deleted': {
        const subscription = event.data.object as Stripe.Subscription;
        const customerId = subscription.customer as string;

        const rows = await sql`
          UPDATE users
          SET subscription_status = 'free',
              stripe_subscription_id = NULL,
              subscription_period_end = NULL
          WHERE stripe_customer_id = ${customerId}
          RETURNING id
        `;
        warnIfNoUser(rows, event.type, customerId);
        break;
      }

      case 'invoice.payment_failed': {
        const invoice = event.data.object as Stripe.Invoice;
        const customerId = invoice.customer as string;

        const rows = await sql`
          UPDATE users SET subscription_status = 'past_due'
          WHERE stripe_customer_id = ${customerId}
          RETURNING id
        `;
        warnIfNoUser(rows, event.type, customerId);
        break;
      }

      case 'checkout.session.completed': {
        // Donations need no DB update. For subscriptions, sync now so we don't depend on
        // customer.subscription.* event ordering/delivery (#30).
        const session = event.data.object as Stripe.Checkout.Session;
        if (session.mode === 'subscription' && session.subscription && session.customer) {
          const subId = typeof session.subscription === 'string' ? session.subscription : session.subscription.id;
          const sub = await stripe.subscriptions.retrieve(subId);
          // eslint-disable-next-line @typescript-eslint/no-explicit-any
          const endTs = (sub as any).current_period_end ?? (sub as any).billing_cycle_anchor;
          const rows = await sql`
            UPDATE users
            SET subscription_status = ${mapSubscriptionStatus(sub)},
                stripe_subscription_id = ${sub.id},
                subscription_period_end = ${endTs ? new Date(endTs * 1000).toISOString() : null}
            WHERE stripe_customer_id = ${session.customer as string}
            RETURNING id
          `;
          warnIfNoUser(rows, event.type, session.customer as string);
        }
        break;
      }

      default:
        break;
    }

    logger.info('webhook_ok', { route: 'stripe/webhook', eventType: event.type, eventId: event.id, ms: Date.now() - startedAt });
    return NextResponse.json({ received: true });
  } catch (error) {
    logger.error('webhook_failed', { route: 'stripe/webhook', eventType: event.type, eventId: event.id, ms: Date.now() - startedAt }, error);
    return NextResponse.json({ error: 'Webhook handler failed' }, { status: 500 });
  }
}
