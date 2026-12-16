import { NextRequest, NextResponse } from 'next/server';
import { parseStatsQuery } from '@/lib/statsApiParams';
import { fetchInstanceBettingStats } from '@/services/statsAggregate';
import { findSharedInstance } from '@/lib/instanceShare';

export const runtime = 'nodejs';

export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ token: string }> },
) {
    try {
        const { token } = await params;
        const instance = await findSharedInstance(token);
        if (!instance) {
            return NextResponse.json({ error: 'Share link not found or expired' }, { status: 404 });
        }

        const parsed = parseStatsQuery(new URL(request.url).searchParams);
        if ('error' in parsed) {
            return NextResponse.json({ error: parsed.error }, { status: 400 });
        }

        const stats = await fetchInstanceBettingStats({
            botInstanceId: String(instance._id),
            period: parsed.period,
            offset: parsed.offset,
            options:
                parsed.excludeMock !== undefined ? { excludeMock: parsed.excludeMock } : undefined,
        });
        return NextResponse.json(stats, {
            headers: { 'Cache-Control': 'no-store' },
        });
    } catch (error) {
        console.error('Error fetching shared instance stats:', error);
        return NextResponse.json({ error: 'Failed to fetch betting stats' }, { status: 500 });
    }
}
