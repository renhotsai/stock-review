import { timingSafeEqual } from 'crypto';
import { logger } from '@/lib/logger';
import { NextResponse } from 'next/server';
import { sql, Stock } from '@/lib/db';
import { getStockPrices, isMarketOpen } from '@/lib/yahoo-finance';
import { missingEmailConfig } from '@/lib/mailer';
import { sendPriceAlertDigest, type AlertPayload } from '@/lib/resend';
import { getLockedStockIds } from '@/lib/subscription-config';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function toNumber(value: unknown): number | null {
  if (value == null) return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

// notifications.user_id scopes the 24h dedup to (user, symbol). Added lazily so
// production works without re-running /api/setup; IF NOT EXISTS makes it a no-op.
let schemaReady = false;
async function ensureSchema() {
  if (schemaReady) return;
  await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS user_id INTEGER`;
  schemaReady = true;
}

type StockWithOwner = Stock & { owner_email: string | null; owner_status: string | null };

function isAuthorized(authHeader: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authHeader ?? '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function GET(request: Request) {
  const startedAt = Date.now();
  // Fail closed: without CRON_SECRET nobody may call this endpoint (#12).
  // Vercel Cron sends `Authorization: Bearer $CRON_SECRET` automatically once the
  // env var is set; the GitHub Actions scheduler sends the same header.
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    logger.error('cron_misconfigured', { route: 'cron/check-prices', missing: 'CRON_SECRET' });
    return NextResponse.json({ error: 'CRON_SECRET is not configured' }, { status: 500 });
  }
  if (!isAuthorized(request.headers.get('authorization'), cronSecret)) {
    return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
  }

  // Only run during market hours (skip for manual triggers without ?force=1)
  const url = new URL(request.url);
  const force = url.searchParams.get('force') === '1';

  if (!force && !isMarketOpen()) {
    return NextResponse.json({ message: 'Market is closed, skipping check' });
  }

  // Check config up front so a missing env var fails loudly on every run,
  // instead of only when a stock happens to cross its entry price.
  const missing = missingEmailConfig();
  if (missing.length > 0) {
    logger.error('cron_misconfigured', { route: 'cron/check-prices', missing });
    return NextResponse.json(
      { error: `Missing configuration: ${missing.join(', ')}` },
      { status: 500 },
    );
  }

  try {
    await ensureSchema();

    // Each alert goes to the stock's owner. Legacy rows without an owner fall
    // back to NOTIFICATION_EMAIL.
    // Fetch all stocks (not only those with entry_price): lock ranking counts every stock.
    const allStocks = (await sql`
      SELECT s.*, u.email AS owner_email, u.subscription_status AS owner_status
      FROM stocks s
      LEFT JOIN users u ON u.id = s.user_id
    `) as StockWithOwner[];

    // Stocks beyond the owner's plan limit are locked after a downgrade: no alerts (#35).
    const locked = new Set<number>();
    const byUser = new Map<number, StockWithOwner[]>();
    for (const s of allStocks) {
      if (s.user_id == null) continue;
      byUser.set(s.user_id, [...(byUser.get(s.user_id) ?? []), s]);
    }
    byUser.forEach(list => {
      getLockedStockIds(list.map(s => s.id), list[0].owner_status).forEach(id => locked.add(id));
    });

    const stocks = allStocks.filter(s => s.entry_price != null && !locked.has(s.id));

    if (stocks.length === 0) {
      return NextResponse.json({ message: 'No stocks to check' });
    }

    const symbols = Array.from(new Set(stocks.map((s) => s.symbol.toUpperCase())));
    const prices = await getStockPrices(symbols);
    const priceBySymbol = new Map(prices.map((p) => [p.symbol, p]));

    const alerts: string[] = [];
    const skipped: string[] = [];
    const errors: string[] = [];
    const failed: { symbol: string; error: string }[] = [];

    const queued = new Set<string>();
    // Alerts are grouped per recipient and sent as one digest after the loop (#28).
    const pending = new Map<string, { alert: AlertPayload; label: string; userId: number | null }[]>();

    for (const stock of stocks) {
      // Run logs are public (GitHub Actions), so label by user id, never email.
      const label = `${stock.symbol}#${stock.user_id ?? '-'}`;
      // DECIMAL columns come back from Neon as strings despite the Stock type,
      // so convert before doing math or calling toFixed.
      const entryPrice = toNumber(stock.entry_price);
      const reviewPrice = toNumber(stock.review_price);
      if (!entryPrice) continue;
      const priceResult = priceBySymbol.get(stock.symbol.toUpperCase());

      if (!priceResult || priceResult.price === null) {
        errors.push(label);
        continue;
      }

      if (priceResult.price > entryPrice) continue;

      // One bad stock must not abort the whole run, so handle each separately.
      try {
        const to =
          stock.owner_email ?? (stock.user_id == null ? process.env.NOTIFICATION_EMAIL : null);
        if (!to) {
          throw new Error(
            stock.user_id == null
              ? 'stock has no owner and NOTIFICATION_EMAIL is not set'
              : 'owner has no email address',
          );
        }

        const [existing] = await sql`
          SELECT id FROM notifications
          WHERE UPPER(symbol) = UPPER(${stock.symbol})
            AND user_id IS NOT DISTINCT FROM ${stock.user_id}
            AND sent_at >= NOW() - INTERVAL '24 hours'
          LIMIT 1
        `;

        // Rows are written after the send, so also dedupe within this run.
        const key = `${stock.user_id ?? '-'}:${stock.symbol.toUpperCase()}`;
        if (existing || queued.has(key)) {
          skipped.push(label);
          continue;
        }
        queued.add(key);

        const group = pending.get(to) ?? [];
        group.push({
          alert: {
            id: stock.id,
            symbol: stock.symbol,
            name: priceResult.name ?? stock.name,
            currentPrice: priceResult.price,
            entryPrice,
            reviewPrice,
            type: stock.type,
          },
          label,
          userId: stock.user_id,
        });
        pending.set(to, group);
      } catch (err) {
        // Strip addresses: this body ends up in public GitHub Actions logs.
        const message = (err instanceof Error ? err.message : String(err)).replace(
          /[^\s<>"']+@[^\s<>"']+/g,
          '[email]',
        );
        logger.error('cron_alert_failed', { route: 'cron/check-prices', symbol: label }, err);
        failed.push({ symbol: label, error: message });
      }
    }

    // One digest per recipient; record notifications only after the send succeeds.
    const appUrl = process.env.NEXT_PUBLIC_APP_URL ?? new URL(request.url).origin;
    for (const [to, group] of Array.from(pending.entries())) {
      try {
        await sendPriceAlertDigest(to, group.map(g => g.alert), appUrl);
      } catch (err) {
        // Strip addresses: this body ends up in public GitHub Actions logs.
        const message = (err instanceof Error ? err.message : String(err)).replace(
          /[^\s<>"']+@[^\s<>"']+/g,
          '[email]',
        );
        logger.error('cron_alert_failed', { route: 'cron/check-prices' }, err);
        for (const g of group) failed.push({ symbol: g.label, error: message });
        continue;
      }
      // Email is out: a failed row insert only means a re-send next run, so record per row.
      for (const g of group) {
        alerts.push(g.label);
        try {
          await sql`
            INSERT INTO notifications (symbol, current_price, entry_price, user_id)
            VALUES (${g.alert.symbol}, ${g.alert.currentPrice}, ${g.alert.entryPrice}, ${g.userId})
          `;
        } catch (err) {
          logger.error('cron_notification_record_failed', { route: 'cron/check-prices', symbol: g.label }, err);
          failed.push({ symbol: g.label, error: 'sent but not recorded' });
        }
      }
    }

    const body = {
      checked: symbols.length,
      alerts,
      skipped,
      errors,
      failed,
      timestamp: new Date().toISOString(),
    };
    logger[failed.length > 0 ? 'error' : 'info']('cron_done', {
      route: 'cron/check-prices',
      ms: Date.now() - startedAt,
      checked: symbols.length,
      alerts: alerts.length,
      failed: failed.length,
    });
    // Non-2xx when any alert failed, so schedulers flag the run as failed.
    return NextResponse.json(body, { status: failed.length > 0 ? 500 : 200 });
  } catch (error) {
    logger.error('route_error', { route: 'GET /api/cron/check-prices', ms: Date.now() - startedAt }, error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
