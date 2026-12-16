import { NextRequest, NextResponse } from 'next/server';
import { findSharedInstance } from '@/lib/instanceShare';

export const runtime = 'nodejs';

/** Chrome pool VPS list for the shared edit form (same data the owner sees). */
export async function GET(
    request: NextRequest,
    { params }: { params: Promise<{ token: string }> },
) {
    const { token } = await params;
    const instance = await findSharedInstance(token);
    if (!instance) {
        return NextResponse.json({ error: 'Share link not found or expired' }, { status: 404 });
    }

    try {
        const baseUrl = process.env.NEXT_PUBLIC_BOTMANAGER_URL || 'http://localhost:4000';
        const bookmaker = request.nextUrl.searchParams.get('bookmaker')?.trim();
        const query = bookmaker ? `?bookmaker=${encodeURIComponent(bookmaker)}` : '';
        const res = await fetch(`${baseUrl}/chrome-pools${query}`);
        if (!res.ok) {
            return NextResponse.json(
                { error: 'Failed to fetch Chrome pool VPS list' },
                { status: res.status },
            );
        }
        const data = await res.json();
        const pools = Array.isArray(data?.pools) ? data.pools : [];
        return NextResponse.json({ pools });
    } catch (e) {
        console.error(e);
        return NextResponse.json(
            { error: 'Failed to fetch Chrome pool VPS list' },
            { status: 500 },
        );
    }
}
