import { timingSafeEqual } from 'crypto';
import { NextResponse } from 'next/server';
import { sql, Stock } from '@/lib/db';
import { getStockPrices, isMarketOpen } from '@/lib/yahoo-finance';
import { missingAlertConfig, sendPriceAlert } from '@/lib/resend';

export const maxDuration = 60;
export const dynamic = 'force-dynamic';

function toNumber(value: unknown): number | null {
  if (value == null) return null;
  const n = typeof value === 'number' ? value : parseFloat(String(value));
  return Number.isFinite(n) ? n : null;
}

function isAuthorized(authHeader: string | null, secret: string): boolean {
  const expected = Buffer.from(`Bearer ${secret}`);
  const actual = Buffer.from(authHeader ?? '');
  return actual.length === expected.length && timingSafeEqual(actual, expected);
}

export async function GET(request: Request) {
  // Fail closed: without CRON_SECRET nobody may call this endpoint (#12).
  // Vercel Cron sends `Authorization: Bearer $CRON_SECRET` automatically once the
  // env var is set; the GitHub Actions scheduler sends the same header.
  const cronSecret = process.env.CRON_SECRET;
  if (!cronSecret) {
    console.error('Cron check-prices: CRON_SECRET is not set, refusing to run');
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
  const missing = missingAlertConfig();
  if (missing.length > 0) {
    console.error(`Cron check-prices: missing env vars: ${missing.join(', ')}`);
    return NextResponse.json(
      { error: `Missing configuration: ${missing.join(', ')}` },
      { status: 500 },
    );
  }

  try {
    const stocks = (await sql`SELECT * FROM stocks WHERE entry_price IS NOT NULL`) as Stock[];

    if (stocks.length === 0) {
      return NextResponse.json({ message: 'No stocks to check' });
    }

    const symbols = Array.from(new Set(stocks.map((s) => s.symbol)));
    const prices = await getStockPrices(symbols);
    const priceBySymbol = new Map(prices.map((p) => [p.symbol, p]));

    const alerts: string[] = [];
    const skipped: string[] = [];
    const errors: string[] = [];
    const failed: { symbol: string; error: string }[] = [];

    for (const stock of stocks) {
      // DECIMAL columns come back from Neon as strings despite the Stock type,
      // so convert before doing math or calling toFixed.
      const entryPrice = toNumber(stock.entry_price);
      const reviewPrice = toNumber(stock.review_price);
      if (!entryPrice) continue;
      const priceResult = priceBySymbol.get(stock.symbol.toUpperCase());

      if (!priceResult || priceResult.price === null) {
        errors.push(stock.symbol);
        continue;
      }

      if (priceResult.price > entryPrice) continue;

      // One bad stock must not abort the whole run, so handle each separately.
      try {
        const [existing] = await sql`
          SELECT id FROM notifications
          WHERE symbol = ${stock.symbol}
            AND sent_at >= NOW() - INTERVAL '24 hours'
          LIMIT 1
        `;

        if (existing) {
          skipped.push(stock.symbol);
          continue;
        }

        await sendPriceAlert({
          symbol: stock.symbol,
          name: priceResult.name ?? stock.name,
          currentPrice: priceResult.price,
          entryPrice,
          reviewPrice,
          type: stock.type,
        });

        await sql`
          INSERT INTO notifications (symbol, current_price, entry_price)
          VALUES (${stock.symbol}, ${priceResult.price}, ${entryPrice})
        `;

        alerts.push(stock.symbol);
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        console.error(`Cron check-prices: alert for ${stock.symbol} failed:`, err);
        failed.push({ symbol: stock.symbol, error: message });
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
    // Non-2xx when any alert failed, so schedulers flag the run as failed.
    return NextResponse.json(body, { status: failed.length > 0 ? 500 : 200 });
  } catch (error) {
    console.error('Cron check-prices error:', error);
    return NextResponse.json({ error: 'Internal server error' }, { status: 500 });
  }
}
