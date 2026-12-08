import type { Stock } from '@/lib/db';

/**
 * Field naming note (kept for DB compatibility, see issues #13/#14):
 *   growth_rate     = PE multiple (本益比倍數), not a growth %. Growth fair = EPS × PE.
 *   discount_factor = BVPS multiplier (BVPS 倍數), not a discount. >1 = premium to book.
 */
export const DEFAULT_BVPS_MULTIPLIER = 1;

export interface ValuationResult {
  fairValue: number | null;
  reviewValue: number | null;
  score: number;
}

export type PriceStatus = 'undervalued' | 'fair' | 'overvalued' | 'unknown';

export function calculateValuation(stock: Stock): ValuationResult {
  const score = calculateScore(stock);
  let fairValue: number | null = null;
  let reviewValue: number | null = null;

  if (stock.type === 'Growth') {
    if (stock.eps_value != null && stock.growth_rate != null) {
      fairValue = stock.eps_value * stock.growth_rate; // EPS × PE multiple
      reviewValue = fairValue * 1.2;
    }
  } else if (stock.type === 'Dividends') {
    if (stock.expected_dividend != null && stock.dividend_return_rate) {
      fairValue = stock.expected_dividend / stock.dividend_return_rate;
      reviewValue = fairValue * 1.5;
    }
  } else if (stock.type === 'Asset') {
    if (stock.bvps != null) {
      const bvpsMultiplier = stock.discount_factor ?? DEFAULT_BVPS_MULTIPLIER;
      fairValue = stock.bvps * bvpsMultiplier;
      reviewValue = stock.bvps;
    }
  }

  return { fairValue, reviewValue, score };
}

export function calculateScore(stock: Stock): number {
  let score = 0;

  // EPS
  if (stock.eps === 'YES') score += 1;

  // FCF
  if (stock.fcf === 'YES') score += 1;

  // ROE
  if (stock.roe === 'YES') score += 1;

  // Interest Coverage
  if (stock.int_cov === 'ABOVE_10') score += 1;
  else if (stock.int_cov === 'ABOVE_4') score += 0.5;
  else if (stock.int_cov === 'NO_DEBT') score += 1;

  // Moat
  if (stock.moat === 'TWO_MOATS') score += 1;
  else if (stock.moat === 'ONE_MOAT') score += 0.5;

  // Net Margin
  if (stock.net_margin === 'ABOVE_20') score += 1;
  else if (stock.net_margin === 'ABOVE_10' || stock.net_margin === 'INCREASING') score += 0.5;

  // Dividends
  if (stock.has_dividends === 'YES') score += 1;

  // Policy (shareholder friendly)
  if (stock.policy === 'YES') score += 0.5;

  // Tech Risk (LOW risk = good, HIGH risk = bad)
  if (stock.tech_risk === 'LOW') score += 0.5;
  else if (stock.tech_risk === 'HIGH') score -= 0.5;

  // Management Risk
  if (stock.mgmt_risk === 'LOW') score += 0.5;
  else if (stock.mgmt_risk === 'HIGH') score -= 0.5;

  return Math.max(0, Math.min(10, score));
}

/**
 * Price status, matching the Sheets colour rules:
 *   price <= fair (Entry)  → undervalued (green, also the alert threshold)
 *   price <= review        → fair (yellow)
 *   otherwise              → overvalued (red)
 *
 * For Asset stocks with a BVPS multiplier > 1 (e.g. BRK.B at 1.2×),
 * fair (BVPS × multiplier) is above review (pure BVPS). The buy point stays
 * at fair, so there is no yellow band: <= fair is undervalued, > fair is
 * overvalued.
 */
export function getPriceStatus(
  currentPrice: number | null,
  fairValue: number | null,
  reviewValue: number | null
): PriceStatus {
  if (currentPrice == null || fairValue == null) return 'unknown';

  if (currentPrice <= fairValue) return 'undervalued';
  if (reviewValue != null && currentPrice <= reviewValue) return 'fair';
  return 'overvalued';
}

/**
 * Upper edge of the yellow ("fair") band. Equals fair value when review is
 * missing or below fair (Asset stocks with multiplier > 1), so the band is empty.
 */
export function getFairBandUpper(fairValue: number, reviewValue: number | null): number {
  return reviewValue != null && reviewValue > fairValue ? reviewValue : fairValue;
}
