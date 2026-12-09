import { neon, type NeonQueryFunction } from '@neondatabase/serverless';

let _sql: NeonQueryFunction<false, false> | null = null;

function getSql(): NeonQueryFunction<false, false> {
  if (!_sql) {
    if (!process.env.DATABASE_URL) {
      throw new Error('DATABASE_URL environment variable is not set');
    }
    _sql = neon(process.env.DATABASE_URL);
  }
  return _sql;
}

// sql tagged template tag — lazy initialized
export const sql: NeonQueryFunction<false, false> = new Proxy(
  function () {} as unknown as NeonQueryFunction<false, false>,
  {
    apply(_target, _thisArg, args) {
      const db = getSql();
      return (db as unknown as (...a: unknown[]) => unknown)(...args);
    },
    get(_target, prop) {
      const db = getSql();
      const val = (db as unknown as Record<string | symbol, unknown>)[prop];
      if (typeof val === 'function') return (val as Function).bind(db);
      return val;
    },
  }
);

export type StockType = 'Growth' | 'Dividends' | 'Asset';

export interface Stock {
  id: number;
  user_id: number | null;
  symbol: string;
  name: string | null;
  type: StockType;
  score: number | null;
  entry_price: number | null;
  review_price: number | null;
  added_date: string | null;
  created_at: string;
  updated_at: string;
  // F.A.C.T.S
  eps: string;
  fcf: string;
  roe: string;
  int_cov: string;
  moat: string;
  net_margin: string;
  has_dividends: string;
  policy: string;
  tech_risk: string;
  mgmt_risk: string;
  // Valuation inputs
  eps_value: number | null;
  growth_rate: number | null;        // PE multiple (本益比倍數), not a growth rate
  expected_dividend: number | null;
  dividend_return_rate: number;
  bvps: number | null;
  discount_factor: number;           // BVPS multiplier (BVPS 倍數), >1 = premium
  notes: string;
  // AI metadata
  data_source: string | null;
  price_as_of: string | null;
  ai_confidence: string | null;
  /** Period-end date of the financial statement EPS/BVPS/dividend were taken from (issue #15). */
  fundamentals_as_of: string | null;
}

export type Notification = {
  id: number;
  symbol: string;
  current_price: number;
  entry_price: number;
  sent_at: string;
};

export interface FinancialCache {
  id: string;
  ticker: string;
  data_type: string;
  data: unknown;
  fetched_at: string;
  expires_at: string;
}

export async function getFinancialCache<T>(ticker: string, dataType: string): Promise<T | null> {
  const rows = await sql`
    SELECT data FROM financial_cache
    WHERE ticker = ${ticker.toUpperCase()}
      AND data_type = ${dataType}
      AND expires_at > NOW()
    LIMIT 1
  `;
  if (rows.length === 0) return null;
  return rows[0].data as T;
}

export async function setFinancialCache(
  ticker: string,
  dataType: string,
  data: unknown,
  ttlDays: number
): Promise<void> {
  const id = crypto.randomUUID();
  const expiresAt = new Date(Date.now() + ttlDays * 24 * 60 * 60 * 1000).toISOString();
  await sql`
    INSERT INTO financial_cache (id, ticker, data_type, data, expires_at)
    VALUES (${id}, ${ticker.toUpperCase()}, ${dataType}, ${JSON.stringify(data)}, ${expiresAt})
    ON CONFLICT (ticker, data_type) DO UPDATE SET
      id         = EXCLUDED.id,
      data       = EXCLUDED.data,
      fetched_at = NOW(),
      expires_at = EXCLUDED.expires_at
  `;
}

export async function setupDatabase() {
  await sql`
    CREATE TABLE IF NOT EXISTS stocks (
      id                   SERIAL PRIMARY KEY,
      symbol               VARCHAR(20)  UNIQUE NOT NULL,
      name                 VARCHAR(100),
      type                 VARCHAR(20),
      score                DECIMAL(4,1)  DEFAULT 0,
      entry_price          DECIMAL(10,2),
      review_price         DECIMAL(10,2),
      added_date           DATE,
      created_at           TIMESTAMPTZ  DEFAULT NOW(),
      updated_at           TIMESTAMPTZ  DEFAULT NOW(),
      eps                  VARCHAR(20)  DEFAULT 'EMPTY',
      fcf                  VARCHAR(20)  DEFAULT 'EMPTY',
      roe                  VARCHAR(20)  DEFAULT 'EMPTY',
      int_cov              VARCHAR(20)  DEFAULT 'EMPTY',
      moat                 VARCHAR(20)  DEFAULT 'EMPTY',
      net_margin           VARCHAR(20)  DEFAULT 'EMPTY',
      has_dividends        VARCHAR(20)  DEFAULT 'EMPTY',
      policy               VARCHAR(20)  DEFAULT 'EMPTY',
      tech_risk            VARCHAR(20)  DEFAULT 'EMPTY',
      mgmt_risk            VARCHAR(20)  DEFAULT 'EMPTY',
      eps_value            DECIMAL(10,2),
      growth_rate          DECIMAL(10,2),
      expected_dividend    DECIMAL(10,2),
      dividend_return_rate DECIMAL(6,4)  DEFAULT 0.04,
      bvps                 DECIMAL(10,2),
      discount_factor      DECIMAL(4,2)  DEFAULT 1.0,
      notes                TEXT          DEFAULT ''
    )
  `;

  // Ensure existing tables have all required columns (idempotent migrations)
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS eps                  VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS fcf                  VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS roe                  VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS int_cov              VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS moat                 VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS net_margin           VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS has_dividends        VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS policy               VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS tech_risk            VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS mgmt_risk            VARCHAR(20) DEFAULT 'EMPTY'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS eps_value            DECIMAL(10,2)`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS growth_rate          DECIMAL(10,2)`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS expected_dividend    DECIMAL(10,2)`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS dividend_return_rate DECIMAL(6,4) DEFAULT 0.04`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS bvps                 DECIMAL(10,2)`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS discount_factor      DECIMAL(4,2) DEFAULT 1.0`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS notes                TEXT DEFAULT ''`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS data_source          VARCHAR(200) DEFAULT ''`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS price_as_of          DATE`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS ai_confidence        VARCHAR(10) DEFAULT 'Low'`;
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS fundamentals_as_of   DATE`;

  // Auth.js required tables
  await sql`
    CREATE TABLE IF NOT EXISTS users (
      id              SERIAL PRIMARY KEY,
      name            VARCHAR(255),
      email           VARCHAR(255) UNIQUE,
      "emailVerified" TIMESTAMPTZ,
      image           TEXT,
      password        TEXT
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS accounts (
      id                  SERIAL PRIMARY KEY,
      "userId"            INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      type                VARCHAR(255) NOT NULL,
      provider            VARCHAR(255) NOT NULL,
      "providerAccountId" VARCHAR(255) NOT NULL,
      refresh_token       TEXT,
      access_token        TEXT,
      expires_at          BIGINT,
      id_token            TEXT,
      scope               TEXT,
      session_state       TEXT,
      token_type          TEXT
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS sessions (
      id             SERIAL PRIMARY KEY,
      "userId"       INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      expires        TIMESTAMPTZ NOT NULL,
      "sessionToken" VARCHAR(255) NOT NULL UNIQUE
    )
  `;

  await sql`
    CREATE TABLE IF NOT EXISTS verification_token (
      identifier TEXT NOT NULL,
      expires    TIMESTAMPTZ NOT NULL,
      token      TEXT NOT NULL,
      PRIMARY KEY (identifier, token)
    )
  `;

  // Add password column to users if it doesn't exist yet (idempotent)
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS password TEXT`;

  // Stripe subscription columns
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_customer_id TEXT`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS stripe_subscription_id TEXT`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_status TEXT DEFAULT 'free'`;
  await sql`ALTER TABLE users ADD COLUMN IF NOT EXISTS subscription_period_end TIMESTAMPTZ`;

  // Add user_id to stocks for multi-user support
  await sql`ALTER TABLE stocks ADD COLUMN IF NOT EXISTS user_id INTEGER REFERENCES users(id) ON DELETE CASCADE`;

  // Drop old single-column unique constraint and replace with composite (symbol, user_id)
  await sql`ALTER TABLE stocks DROP CONSTRAINT IF EXISTS stocks_symbol_key`;
  await sql`CREATE UNIQUE INDEX IF NOT EXISTS stocks_symbol_user_id_idx ON stocks(symbol, user_id)`;

  await sql`
    CREATE TABLE IF NOT EXISTS notifications (
      id            SERIAL PRIMARY KEY,
      symbol        VARCHAR(20)   NOT NULL,
      current_price DECIMAL(10,2) NOT NULL,
      entry_price   DECIMAL(10,2) NOT NULL,
      sent_at       TIMESTAMPTZ   DEFAULT NOW()
    )
  `;
  await sql`ALTER TABLE notifications ADD COLUMN IF NOT EXISTS user_id INTEGER`;

  await sql`
    CREATE TABLE IF NOT EXISTS financial_cache (
      id         TEXT PRIMARY KEY,
      ticker     TEXT NOT NULL,
      data_type  TEXT NOT NULL,
      data       JSONB NOT NULL,
      fetched_at TIMESTAMPTZ DEFAULT NOW(),
      expires_at TIMESTAMPTZ NOT NULL,
      UNIQUE(ticker, data_type)
    )
  `;
}
