import { NextResponse } from 'next/server';
import connectDB from '@/lib/db';
import BotInstance from '@/models/BotInstance';
import { mainbotFetch } from '@/lib/mainbotClient';
import { findSharedInstance } from '@/lib/instanceShare';

export const runtime = 'nodejs';

/** Proxies mainbot `/bot/balance/{id}` for the shared (link-holder) view. */
export async function GET(
    request: Request,
    { params }: { params: Promise<{ token: string }> },
) {
    try {
        const { token } = await params;
        const instance = await findSharedInstance(token);
        if (!instance) {
            return NextResponse.json({ error: 'Share link not found or expired' }, { status: 404 });
        }

        const res = await mainbotFetch(`/bot/balance/${String(instance._id)}`, {
            signal: request.signal,
        });
        if (!res.ok) {
            const body = await res.text();
            return new NextResponse(body || 'Failed to fetch balance', {
                status: res.status,
                headers: { 'Content-Type': res.headers.get('content-type') || 'text/plain; charset=utf-8' },
            });
        }

        const data = await res.json().catch(() => null);
        const balance = Number(data?.balance);
        if (data?.balance != null && Number.isFinite(balance)) {
            await connectDB();
            await BotInstance.updateOne(
                { _id: instance._id },
                { $set: { lastBalance: balance } },
            );
        }

        return NextResponse.json(
            Number.isFinite(balance) ? { balance } : data,
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        if ((error as { name?: string })?.name === 'AbortError') {
            return new NextResponse('Request aborted', { status: 499 });
        }
        console.error('Error fetching shared balance:', error);
        return new NextResponse('Bot server is not reachable', { status: 502 });
    }
}
