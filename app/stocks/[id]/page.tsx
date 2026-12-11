import { sql } from '@/lib/db';
import type { Stock } from '@/lib/db';
import { notFound } from 'next/navigation';
import StockDetailClient from './StockDetailClient';
import Link from 'next/link';
import { getLockedIdsForUser } from '@/lib/stock-access';
import StockDetailHeader from '@/components/StockDetailHeader';

export const revalidate = 0;

export default async function StockDetailPage({ params }: { params: { id: string } }) {
  const id = parseInt(params.id);
  if (isNaN(id)) notFound();

  const [stock] = (await sql`SELECT * FROM stocks WHERE id = ${id}`) as Stock[];
  if (!stock) notFound();

  if (stock.user_id != null && (await getLockedIdsForUser(stock.user_id)).has(stock.id)) {
    return (
      <div className="text-center py-16 text-gray-500">
        <p className="text-lg mb-2">🔒 {stock.symbol}</p>
        <p className="mb-4">此股票超出目前方案上限，已鎖定（資料保留）。 / Locked: over your plan limit (data kept).</p>
        <Link href="/pricing" className="text-blue-600 hover:underline">Upgrade</Link>
      </div>
    );
  }

  return (
    <div>
      <StockDetailHeader
        stockId={stock.id}
        symbol={stock.symbol}
        name={stock.name ?? null}
      />
      <StockDetailClient stock={stock} />
    </div>
  );
}
