'use client';

import type { Stock } from '@/lib/db';
import { calculateValuation, getFairBandUpper, getPriceStatus } from '@/lib/valuation';
import PriceStatusBadge from './PriceStatusBadge';
import ScoreBadge from './ScoreBadge';
import { useTranslation } from '@/contexts/LanguageContext';

interface ValuationCardProps {
  stock: Stock;
  currentPrice: number | null;
}

/** Statements older than this are probably superseded by a newer filing. */
const STALE_FUNDAMENTALS_DAYS = 180;

const priceColorMap = {
  undervalued: 'text-green-700',
  fair:        'text-yellow-700',
  overvalued:  'text-red-700',
  unknown:     'text-blue-700',
};

export default function ValuationCard({ stock, currentPrice }: ValuationCardProps) {
  const { t } = useTranslation();
  const { fairValue, reviewValue, score } = calculateValuation(stock);
  const status = getPriceStatus(currentPrice, fairValue, reviewValue);
  const priceColor = priceColorMap[status];

  // Price range bar math
  let rangeBar: { greenFlex: number; yellowFlex: number; redFlex: number; markerPct: number } | null = null;
  if (fairValue != null && reviewValue != null) {
    // For Asset stocks with multiplier > 1, review (BVPS) < fair, so the
    // yellow band collapses to zero width instead of going negative.
    const upper = getFairBandUpper(fairValue, reviewValue);
    const min = Math.min(fairValue, reviewValue) * 0.7;
    const max = upper * 1.3;
    const span = max - min;
    const fairPct = ((fairValue - min) / span) * 100;
    const reviewPct = ((upper - min) / span) * 100;
    const markerPct = currentPrice != null
      ? Math.min(100, Math.max(0, ((currentPrice - min) / span) * 100))
      : -1;
    rangeBar = {
      greenFlex: fairPct,
      yellowFlex: reviewPct - fairPct,
      redFlex: 100 - reviewPct,
      markerPct,
    };
  }

  const rows = [
    { label: t('valuationCard.currentPrice'), value: currentPrice != null ? `$${currentPrice.toFixed(2)}` : '—', highlight: true },
    { label: t('valuationCard.fairValue'), value: fairValue != null ? `$${fairValue.toFixed(2)}` : '—' },
    { label: t('valuationCard.reviewValue'), value: reviewValue != null ? `$${reviewValue.toFixed(2)}` : '—' },
    { label: t('valuationCard.score'), value: <ScoreBadge score={score} size="sm" /> },
  ];

  // Data date of the EPS / dividend / BVPS behind the fair price (issue #15)
  const asOf = stock.fundamentals_as_of ? String(stock.fundamentals_as_of).slice(0, 10) : null;
  const asOfDays = asOf ? Math.floor((Date.now() - new Date(asOf).getTime()) / 86400000) : null;
  const inputLabel =
    stock.type === 'Growth' ? t('valuationCard.dataDateEps') :
    stock.type === 'Dividends' ? t('valuationCard.dataDateDividend') :
    t('valuationCard.dataDateBvps');
  rows.push({
    label: inputLabel,
    value: asOf ? (
      <span className={asOfDays != null && asOfDays > STALE_FUNDAMENTALS_DAYS ? 'text-amber-600' : ''}>
        {asOf}
        {stock.data_source ? <span className="text-xs text-gray-400 font-normal ml-1">({stock.data_source})</span> : null}
      </span>
    ) : (
      <span className="text-gray-400 font-normal">{t('valuationCard.dataDateUnknown')}</span>
    ),
  });

  const typeLabel =
    stock.type === 'Growth' ? t('valuationCard.formulaGrowth') :
    stock.type === 'Dividends' ? t('valuationCard.formulaDividends') :
    t('valuationCard.formulaAsset');

  return (
    <div className="bg-white border border-gray-200 rounded-xl shadow-sm p-6">
      <div className="flex items-center justify-between mb-4">
        <div>
          <h3 className="text-lg font-bold text-gray-900">{t('valuationCard.title')}</h3>
          <p className="text-xs text-gray-500 mt-0.5">{stock.type} — {typeLabel}</p>
        </div>
        <PriceStatusBadge status={status} />
      </div>

      {rangeBar && (
        <div className="mb-5">
          <div className="relative h-2.5 flex rounded-full overflow-hidden mb-2">
            <div className="bg-green-200" style={{ flex: rangeBar.greenFlex }} />
            <div className="bg-yellow-200" style={{ flex: rangeBar.yellowFlex }} />
            <div className="bg-red-200" style={{ flex: rangeBar.redFlex }} />
            {rangeBar.markerPct >= 0 && (
              <div
                className="absolute top-0 bottom-0 w-0.5 bg-gray-700"
                style={{ left: `${rangeBar.markerPct}%` }}
              />
            )}
          </div>
          <div className="flex justify-between text-xs text-gray-400">
            <span className="flex items-center gap-1">
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-green-400" />
              {t('valuationCard.fairValueShort')} {fairValue != null ? `$${fairValue.toFixed(2)}` : ''}
            </span>
            <span className="flex items-center gap-1">
              {t('valuationCard.reviewValueShort')} {reviewValue != null ? `$${reviewValue.toFixed(2)}` : ''}
              <span className="inline-block w-1.5 h-1.5 rounded-full bg-yellow-400" />
            </span>
          </div>
        </div>
      )}

      <div className="space-y-3">
        {rows.map((row) => (
          <div key={row.label} className="flex items-center justify-between">
            <span className="text-sm text-gray-600">{row.label}</span>
            <span className={`text-sm font-semibold ${row.highlight ? `${priceColor} text-base` : 'text-gray-900'}`}>
              {row.value}
            </span>
          </div>
        ))}
      </div>

      {asOfDays != null && asOfDays > STALE_FUNDAMENTALS_DAYS && (
        <p className="mt-3 text-xs text-amber-600">{t('valuationCard.dataDateStale', { days: asOfDays })}</p>
      )}

      {stock.notes && (
        <div className="mt-4 pt-4 border-t border-gray-100">
          <p className="text-xs text-gray-500 font-medium mb-1">{t('valuationCard.notes')}</p>
          <p className="text-sm text-gray-700">{stock.notes}</p>
        </div>
      )}
    </div>
  );
}
