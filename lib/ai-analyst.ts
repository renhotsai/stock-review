import OpenAI from 'openai';
import type { AISuggestions, StockAIPayload, StockType } from '@/types/stock';
import type { FullFinancials } from '@/types/financials';
import type { ValuationInputs } from '@/lib/fundamentals';
import {
  getStockPrice,
  getCompanyProfile,
  getKeyMetrics,
  getAnnualFinancials,
  getValuationInputs,
} from '@/lib/yahoo-finance';
import { getOrFetch } from '@/lib/financial-cache';
import { logger } from '@/lib/logger';

/*
 * Issue #15: the AI is NOT a data source.
 *   - EPS (TTM), dividend and BVPS come from FMP / Yahoo Finance (`fundamentals`).
 *   - GPT only classifies the type, scores F.A.C.T.S and suggests multipliers
 *     (PE, target yield, BVPS multiplier) with a rationale. The user applies
 *     a suggestion explicitly in the form.
 */

// ── Sanitizer ─────────────────────────────────────────────────────────────────

function pick<T>(v: unknown, allowed: readonly T[], fallback: T): T {
  return allowed.includes(v as T) ? (v as T) : fallback;
}
function safeNum(v: unknown): number | null {
  if (v == null) return null;
  const n = Number(v);
  return isFinite(n) && n > 0 ? n : null;
}

type AIQualitative = Omit<
  StockAIPayload,
  'ticker' | 'currentPrice' | 'currency' | 'priceAsOf' | 'fundamentals' | 'dataSource' | 'aiError'
>;

function sanitize(raw: Record<string, unknown>, fallbackName: string): AIQualitative {
  const suggestions: AISuggestions = {
    growth_rate:          safeNum(raw.suggested_pe),
    dividend_return_rate: safeNum(raw.suggested_yield),
    discount_factor:      safeNum(raw.suggested_bvps_multiplier),
    rationale: typeof raw.multiplier_rationale === 'string' ? raw.multiplier_rationale : '',
  };
  // A yield given as a percent (e.g. 4) instead of a decimal is not usable.
  if (suggestions.dividend_return_rate != null && suggestions.dividend_return_rate >= 1) {
    suggestions.dividend_return_rate = null;
  }
  return {
    type: pick(raw.type, ['Growth', 'Dividends', 'Asset'] as StockType[], 'Dividends'),
    name: typeof raw.name === 'string' && raw.name ? raw.name : fallbackName,
    suggestions,
    eps:           pick(raw.eps,           ['YES', 'NO', 'EMPTY'],                                'EMPTY'),
    fcf:           pick(raw.fcf,           ['YES', 'NO', 'EMPTY'],                                'EMPTY'),
    roe:           pick(raw.roe,           ['YES', 'NO', 'EMPTY'],                                'EMPTY'),
    int_cov:       pick(raw.int_cov,       ['ABOVE_10', 'ABOVE_4', 'NO_DEBT', 'NO', 'EMPTY'],     'EMPTY'),
    moat:          pick(raw.moat,          ['TWO_MOATS', 'ONE_MOAT', 'NO', 'EMPTY'],              'EMPTY'),
    net_margin:    pick(raw.net_margin,    ['ABOVE_20', 'ABOVE_10', 'INCREASING', 'NO', 'EMPTY'], 'EMPTY'),
    has_dividends: pick(raw.has_dividends, ['YES', 'NO', 'EMPTY'],                                'EMPTY'),
    policy:        pick(raw.policy,        ['YES', 'NO', 'EMPTY'],                                'EMPTY'),
    tech_risk:     pick(raw.tech_risk,     ['LOW', 'MEDIUM', 'HIGH', 'EMPTY'],                    'EMPTY'),
    mgmt_risk:     pick(raw.mgmt_risk,     ['LOW', 'MEDIUM', 'HIGH', 'EMPTY'],                    'EMPTY'),
    notes:      typeof raw.notes === 'string' ? raw.notes : '',
    confidence: pick(raw.confidence, ['High', 'Medium', 'Low'] as const, 'Low'),
  };
}

// ── Prompt builder ─────────────────────────────────────────────────────────────

function fmt(v: number | null | undefined, d = 2): string {
  return v == null ? 'n/a' : v.toFixed(d);
}
function pct(v: number | null | undefined): string {
  return v == null ? 'n/a' : `${(v * 100).toFixed(1)}%`;
}
function big(v: number | null | undefined): string {
  if (v == null) return 'n/a';
  const a = Math.abs(v);
  if (a >= 1e9) return `$${(v / 1e9).toFixed(2)}B`;
  if (a >= 1e6) return `$${(v / 1e6).toFixed(2)}M`;
  return `$${v.toLocaleString()}`;
}

function buildPrompt(
  ticker: string,
  price: number | null,
  f: ValuationInputs,
  fin: FullFinancials | null,
): string {
  const p = fin?.profile;
  const m = fin?.metrics;
  const annuals = fin?.annuals ?? [];

  const profile = p
    ? `Company: ${p.name} | Sector: ${p.sector} | Industry: ${p.industry} | Market cap: ${big(p.marketCap)}
Description: ${p.description?.slice(0, 400) ?? ''}`
    : 'Company profile: not available';

  const metrics = m
    ? `TTM metrics: ROE ${pct(m.roe)} | Net margin ${pct(m.netMargin)} | Op margin ${pct(m.operatingMargin)} | D/E ${fmt(m.debtToEquity)} | Payout ${pct(m.payoutRatio)} | P/E ${fmt(m.peRatio, 1)} | P/B ${fmt(m.pbRatio, 1)}`
    : 'TTM metrics: not available';

  const history = annuals.length
    ? `Annual history (newest first):\n${annuals
        .map((a) => `  ${a.year}: Revenue ${big(a.revenue)} | Net income ${big(a.netIncome)} | EPS ${fmt(a.eps)} | FCF ${big(a.freeCashFlow)}`)
        .join('\n')}`
    : 'Annual history: not available';

  return `You are a professional equity analyst. Analyze ${ticker} for a value investor's tracking sheet.

REPORTED DATA (from Financial Modeling Prep / Yahoo Finance — treat as fact, do not restate or change it):
Price: ${price != null ? `$${price.toFixed(2)}` : 'n/a'}
EPS (TTM): ${fmt(f.eps)} | Book value per share: ${fmt(f.bvps)} | Annual dividend per share: ${fmt(f.dividend)}
Statement period: ${f.period ?? 'n/a'} (period end ${f.asOf ?? 'n/a'})
${profile}
${metrics}
${history}

Your job is qualitative only. You must NOT output EPS, dividend, book value or price figures.

1. Classify into ONE type:
   - "Growth": valued on earnings (EPS × PE multiple); no or low dividend.
   - "Dividends": mature company valued on dividend yield; pays regular, meaningful dividends.
   - "Asset": valued on book value (banks, insurers, holding companies like BRK.B).
2. Score F.A.C.T.S using the data above (EMPTY only if the data truly can't tell).
3. Suggest the multiplier for the chosen type only (others null):
   - Growth: suggested_pe, a conservative PE multiple (typically 10–30).
   - Dividends: suggested_yield, a target dividend yield as a decimal (e.g. 0.04).
   - Asset: suggested_bvps_multiplier (1 = buy at book value, >1 premium e.g. BRK.B 1.2, <1 discount).

Return ONLY this JSON:
{
  "name": "Full company name",
  "type": "Growth" | "Dividends" | "Asset",
  "suggested_pe": number | null,
  "suggested_yield": number | null,
  "suggested_bvps_multiplier": number | null,
  "multiplier_rationale": "one or two sentences on why that multiple",
  "eps":          "YES" | "NO" | "EMPTY",
  "fcf":          "YES" | "NO" | "EMPTY",
  "roe":          "YES" | "NO" | "EMPTY",
  "int_cov":      "ABOVE_10" | "ABOVE_4" | "NO_DEBT" | "NO" | "EMPTY",
  "moat":         "TWO_MOATS" | "ONE_MOAT" | "NO" | "EMPTY",
  "net_margin":   "ABOVE_20" | "ABOVE_10" | "INCREASING" | "NO" | "EMPTY",
  "has_dividends":"YES" | "NO" | "EMPTY",
  "policy":       "YES" | "NO" | "EMPTY",
  "tech_risk":    "LOW" | "MEDIUM" | "HIGH" | "EMPTY",
  "mgmt_risk":    "LOW" | "MEDIUM" | "HIGH" | "EMPTY",
  "notes": "brief explanation of the type and the F.A.C.T.S judgement",
  "confidence": "High" | "Medium" | "Low"
}

Rules:
- eps: YES if EPS has grown consistently over 3+ years
- fcf: YES if free cash flow is consistently positive
- roe: YES if ROE > 15% (for negative equity from buybacks, judge economic ROE)
- int_cov: NO_DEBT if D/E < 0.5; ABOVE_10 if coverage > 10x; ABOVE_4 if 4–10x; NO if < 4x
- moat: TWO_MOATS if brand + another advantage; ONE_MOAT if one clear advantage; NO otherwise
- net_margin: ABOVE_20 if >20%; ABOVE_10 if >10%; INCREASING if growing YoY; NO otherwise
- policy: YES if shareholder-friendly (buybacks, dividends, low dilution)
- confidence: how sure you are of the qualitative judgement given the data provided`;
}

// ── Main function ──────────────────────────────────────────────────────────────

/** Short, user-facing reason the AI step failed (e.g. OpenAI 429 no credits). */
function describeAIError(err: unknown): string {
  const status = (err as { status?: number })?.status;
  if (status === 429) return 'OpenAI quota exhausted (429)';
  if (status === 401) return 'OpenAI API key rejected (401)';
  const msg = err instanceof Error ? err.message : String(err);
  return msg.slice(0, 160);
}

export async function analyzeStock(ticker: string): Promise<StockAIPayload> {
  const apiKey = process.env.OPENAI_API_KEY;
  const t = ticker.toUpperCase();
  const today = new Date().toISOString().split('T')[0];

  // Real data first: price (Yahoo), valuation inputs (FMP + Yahoo dividends),
  // and the cached full financials used as context for the qualitative call.
  const [priceResult, fundamentals, fin] = await Promise.all([
    getStockPrice(t),
    getOrFetch<ValuationInputs>(
      t, 'valuation_inputs', () => getValuationInputs(t), 1,
      (d) => d.eps != null || d.bvps != null || d.dividend != null,
    ).catch(() => getValuationInputs(t)),
    getOrFetch<FullFinancials>(
      t, 'full_financials',
      async () => {
        const [profile, metrics, annuals] = await Promise.all([
          getCompanyProfile(t), getKeyMetrics(t), getAnnualFinancials(t),
        ]);
        return { profile, metrics, annuals, fetchedAt: new Date().toISOString() };
      },
      1,
      (d) => d.metrics !== null || d.profile !== null,
    ).catch(() => null),
  ]);

  // The AI step is optional: reported data is still returned if it fails.
  let raw: Record<string, unknown> = {};
  let aiError: string | null = null;
  if (!apiKey) {
    aiError = 'OPENAI_API_KEY is not configured';
  } else {
    try {
      raw = await runAI(apiKey, buildPrompt(t, priceResult.price, fundamentals, fin));
    } catch (err) {
      logger.error('openai_call_failed', { fn: 'analyze' }, err);
      aiError = describeAIError(err);
    }
  }
  const ai = sanitize(raw, fin?.profile?.name ?? priceResult.name ?? t);
  if (aiError) {
    // Without the AI, guess the type from reported data; the user can change it.
    ai.type = fundamentals.dividend != null && fundamentals.dividend > 0 ? 'Dividends' : 'Growth';
    ai.confidence = 'Low';
  }

  const sources = new Set<string>();
  if (fundamentals.epsSource) sources.add(fundamentals.epsSource);
  if (fundamentals.bvpsSource) sources.add(fundamentals.bvpsSource);
  if (fundamentals.dividendSource) sources.add(fundamentals.dividendSource);

  return {
    ...ai,
    ticker: t,
    currentPrice: priceResult.price,
    currency: fin?.profile?.currency || 'USD',
    priceAsOf: today,
    fundamentals,
    aiError,
    dataSource: Array.from(sources).join(' + ') + (fundamentals.period ? ` · ${fundamentals.period}` : ''),
  };
}

async function runAI(apiKey: string, prompt: string): Promise<Record<string, unknown>> {
  const openai = new OpenAI({ apiKey });
  const completion = await openai.chat.completions.create({
    model: 'gpt-4o',
    messages: [
      {
        role: 'system',
        content: 'You are a financial analyst. Always respond with valid JSON only, no markdown or extra text.',
      },
      { role: 'user', content: prompt },
    ],
    response_format: { type: 'json_object' },
    temperature: 0.1,
  });

  return JSON.parse(completion.choices[0].message.content ?? '{}') as Record<string, unknown>;
}
