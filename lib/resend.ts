import { sendEmail } from '@/lib/mailer';
import { buildDigestHtml, type AlertPayload } from '@/lib/alert-digest';

export type { AlertPayload };

// One email per recipient per cron run.
export async function sendPriceAlertDigest(to: string, alerts: AlertPayload[], appUrl: string) {
  const subject =
    alerts.length === 1
      ? `📉 ${alerts[0].symbol} 已達合理買入價 $${alerts[0].currentPrice.toFixed(2)}`
      : `📉 ${alerts.length} 檔股票已達合理買入價：${alerts.map(a => a.symbol).join('、')}`;
  await sendEmail({ to, subject, html: buildDigestHtml(alerts, appUrl) });
}
