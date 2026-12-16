import { NextResponse } from 'next/server';
import { findSharedInstance, toPublicInstance } from '@/lib/instanceShare';

export const runtime = 'nodejs';

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ token: string }> },
) {
    try {
        const { token } = await params;
        const instance = await findSharedInstance(token);
        if (!instance) {
            return NextResponse.json({ error: 'Share link not found or expired' }, { status: 404 });
        }
        return NextResponse.json(toPublicInstance(instance), {
            headers: { 'Cache-Control': 'no-store' },
        });
    } catch (error) {
        console.error('Error fetching shared instance:', error);
        return NextResponse.json({ error: 'Failed to fetch shared instance' }, { status: 500 });
    }
}
