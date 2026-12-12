import { NextResponse } from 'next/server';
import { analyzeStock } from '@/lib/ai-analyst';
import { logger } from '@/lib/logger';

export const maxDuration = 60;

export async function POST(request: Request) {
  const body = await request.json();
  const ticker: string = (body.ticker ?? '').trim().toUpperCase();

  if (!ticker) {
    return NextResponse.json({ error: 'ticker is required' }, { status: 400 });
  }

  try {
    const payload = await analyzeStock(ticker);
    return NextResponse.json(payload);
  } catch (err) {
    logger.error('analyze_failed', { route: 'POST /api/stocks/analyze' }, err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : String(err) },
      { status: 500 },
    );
  }
}
