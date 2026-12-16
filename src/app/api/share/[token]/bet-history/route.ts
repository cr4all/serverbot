import { NextRequest, NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import BetHistory from '@/models/BetHistory';
import { findSharedInstance } from '@/lib/instanceShare';

export const runtime = 'nodejs';

const PUBLIC_BET_BASE_FIELDS = {
    createdAt: 1,
    tip_id: 1,
    tip: 1,
    stake: 1,
    failedCount: 1,
    status: 1,
    placeStatus: 1,
    odds: 1,
};

const PUBLIC_BET_FIELDS = {
    ...PUBLIC_BET_BASE_FIELDS,
    'settlement.status': 1,
    'settlement.result': 1,
    'settlement.grossReturn': 1,
    'settlement.profit': 1,
    'settlement.settledAt': 1,
    'settlement.source': 1,
};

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

        await connectDB();

        const url = new URL(request.url);
        const limit = Math.min(Math.max(Number(url.searchParams.get('limit') || '25'), 1), 100);
        const page = Math.max(Number(url.searchParams.get('page') || '1') || 1, 1);
        const includeSettlement = url.searchParams.get('includeSettlement') !== 'false';
        const placeStatusRaw = String(url.searchParams.get('placeStatus') || 'ALL').trim().toUpperCase();
        const placeStatus =
            placeStatusRaw === '' || placeStatusRaw === 'ALL' ? null : placeStatusRaw;

        if (placeStatus != null && placeStatus !== 'SUCCESS' && placeStatus !== 'FAILED') {
            return NextResponse.json(
                { error: 'placeStatus must be SUCCESS, FAILED, or ALL' },
                { status: 400 },
            );
        }

        const filter: Record<string, unknown> = { botInstanceId: instance._id };
        if (placeStatus) {
            filter.$or = [{ placeStatus }, { status: placeStatus }];
        }

        const query = BetHistory.find(filter).sort({ createdAt: -1 });
        query.select(includeSettlement ? PUBLIC_BET_FIELDS : PUBLIC_BET_BASE_FIELDS);

        const skip = (page - 1) * limit;
        const [bets, total] = await Promise.all([
            query.skip(skip).limit(limit).lean(),
            BetHistory.countDocuments(filter),
        ]);
        const totalPages = Math.max(1, Math.ceil(total / limit));

        return NextResponse.json(
            {
                bets,
                pagination: { page, limit, total, totalPages },
            },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Error fetching shared bet history:', error);
        return NextResponse.json({ error: 'Failed to fetch bet history' }, { status: 500 });
    }
}
