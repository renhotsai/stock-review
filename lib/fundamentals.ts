/**
 * Valuation inputs (EPS, BVPS, dividend) taken from real reported data.
 *
 * Issue #15: these numbers decide the fair buy price, so they must come from
 * FMP / Yahoo Finance, never from an LLM. This file is pure (no fetch, no `@/`
 * imports) so it can be unit-tested with `node --test`.
 */

/** Per-share fields of FMP `/stable/ratios-ttm` that valuation needs. */
export interface FmpPerShareTTM {
  netIncomePerShareTTM?: number | string | null;
  bookValuePerShareTTM?: number | string | null;
  dividendPerShareTTM?: number | string | null;
}

/** Latest FMP `/stable/balance-sheet-statement` row (only the date fields). */
export interface FmpStatementDate {
  date?: string | null;          // period end, e.g. "2025-09-27"
  period?: string | null;        // "Q3", "FY"
  fiscalYear?: string | null;    // "2025"
  calendarYear?: string | null;  // legacy v3 name
}

export interface DividendPoint {
  date: string;   // YYYY-MM-DD (ex-dividend date)
  amount: number;
}

export type DataSource = 'FMP' | 'Yahoo Finance';

export interface ValuationInputs {
  /** EPS, trailing twelve months (FMP ratios-ttm netIncomePerShareTTM). */
  eps: number | null;
  /** Book value per share (FMP ratios-ttm bookValuePerShareTTM). */
  bvps: number | null;
  /** Annual dividend per share, trailing twelve months. */
  dividend: number | null;
  /** Period-end date of the latest financial statement the TTM data is based on. */
  asOf: string | null;
  /** Human label of that period, e.g. "FY2025 Q3". */
  period: string | null;
  epsSource: DataSource | null;
  bvpsSource: DataSource | null;
  dividendSource: DataSource | null;
}

function num(v: unknown): number | null {
  if (v == null || v === '') return null;
  const n = typeof v === 'string' ? parseFloat(v) : Number(v);
  return Number.isFinite(n) ? n : null;
}

function round(v: number | null, digits = 4): number | null {
  if (v == null) return null;
  const f = 10 ** digits;
  return Math.round(v * f) / f;
}

/** Sum of dividends with an ex-date in the 365 days up to `today`. */
export function trailingTwelveMonthDividend(
  records: DividendPoint[],
  today: Date = new Date(),
): number | null {
  const cutoff = new Date(today.getTime() - 365 * 86400000).toISOString().slice(0, 10);
  const end = today.toISOString().slice(0, 10);
  const recent = records.filter((r) => r.date > cutoff && r.date <= end && r.amount > 0);
  if (recent.length === 0) return null;
  return recent.reduce((s, r) => s + r.amount, 0);
}

/**
 * Combine FMP TTM per-share data, the latest statement date and Yahoo dividend
 * history into the three valuation inputs. A value that no source provides
 * stays null ("no data"); nothing is estimated or filled in.
 */
export function buildValuationInputs(
  ratios: FmpPerShareTTM | null,
  latestStatement: FmpStatementDate | null,
  dividends: DividendPoint[],
  today: Date = new Date(),
): ValuationInputs {
  const eps = num(ratios?.netIncomePerShareTTM);
  const bvps = num(ratios?.bookValuePerShareTTM);

  // Dividend: FMP TTM first. If FMP has no figure (or reports 0 while Yahoo
  // shows payments in the last 12 months), use Yahoo's actual payments.
  let dividend: number | null = num(ratios?.dividendPerShareTTM);
  let dividendSource: DataSource | null = dividend != null ? 'FMP' : null;
  if (dividend == null || dividend <= 0) {
    const yahoo = trailingTwelveMonthDividend(dividends, today);
    if (yahoo != null) {
      dividend = yahoo;
      dividendSource = 'Yahoo Finance';
    }
  }

  const year = latestStatement?.fiscalYear ?? latestStatement?.calendarYear ?? null;
  const p = latestStatement?.period ?? null;
  const period = year ? (p && p !== 'FY' ? `FY${year} ${p}` : `FY${year}`) : null;
  const hasFmp = eps != null || bvps != null;

  return {
    eps: round(eps),
    bvps: round(bvps),
    dividend: round(dividend),
    asOf: hasFmp ? (latestStatement?.date ?? null) : null,
    period: hasFmp ? period : null,
    epsSource: eps != null ? 'FMP' : null,
    bvpsSource: bvps != null ? 'FMP' : null,
    dividendSource,
  };
}
