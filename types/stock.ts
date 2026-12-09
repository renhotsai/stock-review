export type StockType = 'Growth' | 'Dividends' | 'Asset';

export type FactsValue =
  | 'EMPTY'
  | 'YES'
  | 'NO'
  | 'ABOVE_10'
  | 'ABOVE_4'
  | 'NO_DEBT'
  | 'TWO_MOATS'
  | 'ONE_MOAT'
  | 'ABOVE_20'
  | 'ABOVE_10'
  | 'INCREASING'
  | 'LOW'
  | 'MEDIUM'
  | 'HIGH';

export interface Stock {
  id: number;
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
  growth_rate: number | null;      // PE multiple (本益比倍數)
  expected_dividend: number | null;
  dividend_return_rate: number;
  bvps: number | null;
  discount_factor: number;         // BVPS multiplier (BVPS 倍數), >1 = premium
  notes: string;
}

export interface StockWithPrice extends Stock {
  current_price: number | null;
  price_error?: boolean;
}

// ── Lookup payload (returned by /api/stocks/analyze) ─────────────────────────

import type { ValuationInputs } from '@/lib/fundamentals';

/**
 * Issue #15: the numbers that set the fair price (EPS, dividend, BVPS) come
 * from `fundamentals` (FMP / Yahoo Finance). The AI only classifies the stock,
 * scores F.A.C.T.S and *suggests* multipliers, which the user must apply.
 */
export interface AISuggestions {
  growth_rate: number | null;          // Growth: suggested PE multiple
  dividend_return_rate: number | null; // Dividends: suggested target yield (e.g. 0.04)
  discount_factor: number | null;      // Asset: suggested BVPS multiplier
  rationale: string;
}

export interface StockAIPayload {
  ticker: string;
  type: StockType;
  name: string;

  // Live price (Yahoo Finance)
  currentPrice: number | null;
  currency: string;
  priceAsOf: string;    // YYYY-MM-DD

  // Valuation inputs from real reported data — never from the AI
  fundamentals: ValuationInputs;

  // AI multiplier suggestions (user must confirm before they are used)
  suggestions: AISuggestions;

  // F.A.C.T.S (same enum values as DB)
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

  // AI metadata
  /** Set when the AI step failed (e.g. no OpenAI credits); F.A.C.T.S are then empty. */
  aiError: string | null;
  notes: string;
  dataSource: string;
  confidence: 'High' | 'Medium' | 'Low';
}
