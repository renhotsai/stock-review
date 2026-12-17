export type AlertPayload = {
  id: number;
  symbol: string;
  name: string | null;
  currentPrice: number;
  entryPrice: number;
  reviewPrice: number | null;
  type: string | null;
};

const esc = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');

export function buildDigestHtml(alerts: AlertPayload[], appUrl: string): string {
  const cards = alerts
    .map(a => {
      const discount = (((a.entryPrice - a.currentPrice) / a.entryPrice) * 100).toFixed(1);
      const title = a.name ? `${esc(a.name)} (${esc(a.symbol)})` : esc(a.symbol);
      const meta = [
        `合理買入價 $${a.entryPrice.toFixed(2)}`,
        a.reviewPrice ? `重新估值 $${a.reviewPrice.toFixed(2)}` : null,
        a.type ? esc(a.type) : null,
      ]
        .filter(Boolean)
        .join(' · ');
      return `
      <div style="border:1px solid #e5e7eb; border-radius:8px; padding:16px; margin-top:12px;">
        <div style="font-weight:bold; font-size:16px;">${title}</div>
        <div style="margin-top:6px;">
          <span style="color:#16a34a; font-size:20px; font-weight:bold;">$${a.currentPrice.toFixed(2)}</span>
          <span style="color:#ca8a04; font-weight:bold; margin-left:8px;">低於合理價 ${discount}%</span>
        </div>
        <div style="color:#6b7280; font-size:13px; margin-top:6px;">${meta}</div>
        <a href="${esc(appUrl)}/stocks/${a.id}" style="display:inline-block; margin-top:10px; background:#16a34a; color:#fff; padding:8px 14px; border-radius:6px; text-decoration:none; font-size:14px;">在 App 查看</a>
      </div>`;
    })
    .join('');

  return `
    <div style="font-family: sans-serif; max-width: 600px; margin: 0 auto; padding:0 12px;">
      <h2 style="color:#16a34a;">📉 ${alerts.length} 檔股票已達合理買入價</h2>
      ${cards}
      <p style="color:#6b7280; font-size:12px; margin-top:24px;">
        此通知由 Stock Review 系統自動發送。股價資訊可能有延遲，請自行確認後再做投資決定。
      </p>
    </div>`;
}
