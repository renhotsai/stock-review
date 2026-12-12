import { NextResponse } from 'next/server';
import { sql } from '@/lib/db';
import { auth } from '@/auth';
import { getStockLimit } from '@/lib/subscription-config';
import { getLockedIdsForUser } from '@/lib/stock-access';
import { logger } from '@/lib/logger';

export async function GET() {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const userId = Number(session.user.id);
    const stocks = await sql`
      SELECT * FROM stocks WHERE user_id = ${userId} ORDER BY symbol ASC
    `;
    return NextResponse.json(stocks);
  } catch (error) {
    logger.error('route_error', { route: 'GET /api/stocks' }, error);
    return NextResponse.json({ error: 'Failed to fetch stocks' }, { status: 500 });
  }
}

export async function POST(request: Request) {
  try {
    const session = await auth();
    if (!session?.user?.id) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }
    const userId = Number(session.user.id);

    const body = await request.json();
    const {
      symbol, name, type, score, entry_price, review_price, added_date,
      eps, fcf, roe, int_cov, moat, net_margin, has_dividends, policy, tech_risk, mgmt_risk,
      eps_value, growth_rate, expected_dividend, dividend_return_rate, bvps, discount_factor, notes,
      data_source, price_as_of, ai_confidence, fundamentals_as_of,
    } = body;

    if (!symbol) {
      return NextResponse.json({ error: 'symbol is required' }, { status: 400 });
    }

    // Enforce subscription stock limit (skip for updates — symbol already exists)
    const [existing] = await sql`
      SELECT id FROM stocks WHERE symbol = ${symbol.toUpperCase()} AND user_id = ${userId}
    `;
    if (existing && (await getLockedIdsForUser(userId)).has(Number(existing.id))) {
      return NextResponse.json({ error: 'stock_locked' }, { status: 403 });
    }
    if (!existing) {
      const [countRow] = await sql`SELECT COUNT(*) AS count FROM stocks WHERE user_id = ${userId}`;
      const [userRow] = await sql`SELECT subscription_status FROM users WHERE id = ${userId}`;
      const limit = getStockLimit(userRow?.subscription_status as string);
      if (Number(countRow?.count ?? 0) >= limit) {
        return NextResponse.json({ error: 'limit_reached', limit }, { status: 403 });
      }
    }

    const [stock] = await sql`
      INSERT INTO stocks (
        user_id,
        symbol, name, type, score, entry_price, review_price, added_date,
        eps, fcf, roe, int_cov, moat, net_margin, has_dividends, policy, tech_risk, mgmt_risk,
        eps_value, growth_rate, expected_dividend, dividend_return_rate, bvps, discount_factor, notes,
        data_source, price_as_of, ai_confidence, fundamentals_as_of
      )
      VALUES (
        ${userId},
        ${symbol.toUpperCase()},
        ${name ?? null},
        ${type ?? null},
        ${score ?? 0},
        ${entry_price ?? null},
        ${review_price ?? null},
        ${added_date ?? null},
        ${eps ?? 'EMPTY'},
        ${fcf ?? 'EMPTY'},
        ${roe ?? 'EMPTY'},
        ${int_cov ?? 'EMPTY'},
        ${moat ?? 'EMPTY'},
        ${net_margin ?? 'EMPTY'},
        ${has_dividends ?? 'EMPTY'},
        ${policy ?? 'EMPTY'},
        ${tech_risk ?? 'EMPTY'},
        ${mgmt_risk ?? 'EMPTY'},
        ${eps_value ?? null},
        ${growth_rate ?? null},
        ${expected_dividend ?? null},
        ${dividend_return_rate ?? 0.04},
        ${bvps ?? null},
        ${discount_factor ?? 1},
        ${notes ?? ''},
        ${data_source ?? null},
        ${price_as_of ?? null},
        ${ai_confidence ?? 'Low'},
        ${fundamentals_as_of ?? null}
      )
      ON CONFLICT (symbol, user_id) DO UPDATE SET
        name                 = EXCLUDED.name,
        type                 = EXCLUDED.type,
        score                = EXCLUDED.score,
        entry_price          = EXCLUDED.entry_price,
        review_price         = EXCLUDED.review_price,
        added_date           = EXCLUDED.added_date,
        eps                  = EXCLUDED.eps,
        fcf                  = EXCLUDED.fcf,
        roe                  = EXCLUDED.roe,
        int_cov              = EXCLUDED.int_cov,
        moat                 = EXCLUDED.moat,
        net_margin           = EXCLUDED.net_margin,
        has_dividends        = EXCLUDED.has_dividends,
        policy               = EXCLUDED.policy,
        tech_risk            = EXCLUDED.tech_risk,
        mgmt_risk            = EXCLUDED.mgmt_risk,
        eps_value            = EXCLUDED.eps_value,
        growth_rate          = EXCLUDED.growth_rate,
        expected_dividend    = EXCLUDED.expected_dividend,
        dividend_return_rate = EXCLUDED.dividend_return_rate,
        bvps                 = EXCLUDED.bvps,
        discount_factor      = EXCLUDED.discount_factor,
        notes                = EXCLUDED.notes,
        data_source          = EXCLUDED.data_source,
        price_as_of          = EXCLUDED.price_as_of,
        ai_confidence        = EXCLUDED.ai_confidence,
        fundamentals_as_of   = EXCLUDED.fundamentals_as_of,
        updated_at           = NOW()
      RETURNING *
    `;

    return NextResponse.json(stock, { status: 201 });
  } catch (error) {
    logger.error('route_error', { route: 'POST /api/stocks' }, error);
    return NextResponse.json({ error: 'Failed to create stock' }, { status: 500 });
  }
}
