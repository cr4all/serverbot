import { NextResponse } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import connectDB from '@/lib/db';
import BotInstance from '@/models/BotInstance';
import { ownedInstanceQuery } from '@/lib/botInstanceService';
import {
    generateShareToken,
    hashShareToken,
    shareExpiryFromDays,
} from '@/lib/instanceShare';

export const runtime = 'nodejs';

async function requireOwner(id: string) {
    const session = (await getServerSession(authOptions)) as {
        user?: { id?: string; role?: string };
    } | null;
    if (!session?.user?.id) {
        return { error: NextResponse.json({ error: 'Unauthorized' }, { status: 401 }) };
    }
    await connectDB();
    const isAdmin = session.user.role === 'admin';
    const query = ownedInstanceQuery(id, session.user.id, isAdmin);
    const instance = await BotInstance.findOne(query)
        .select('_id shareEnabled shareCreatedAt shareExpiresAt shareCanControl')
        .lean();
    if (!instance) {
        return { error: NextResponse.json({ error: 'Bot instance not found or unauthorized' }, { status: 404 }) };
    }
    return { instance, userId: session.user.id };
}

export async function GET(
    _request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await params;
        const owned = await requireOwner(id);
        if ('error' in owned) return owned.error;
        return NextResponse.json(
            {
                enabled: owned.instance.shareEnabled === true,
                createdAt: owned.instance.shareCreatedAt ?? null,
                expiresAt: owned.instance.shareExpiresAt ?? null,
                canControl: owned.instance.shareCanControl === true,
            },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Error reading instance share:', error);
        return NextResponse.json({ error: 'Failed to read share settings' }, { status: 500 });
    }
}

export async function POST(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await params;
        const owned = await requireOwner(id);
        if ('error' in owned) return owned.error;

        const body = await request.json().catch(() => ({}));
        const token = generateShareToken();
        const now = new Date();
        const expiresAt = shareExpiryFromDays(body?.expiresInDays);
        const canControl = body?.canControl === true;

        const updated = await BotInstance.findOneAndUpdate(
            { _id: id },
            {
                $set: {
                    shareTokenHash: hashShareToken(token),
                    shareEnabled: true,
                    shareCreatedAt: now,
                    shareCreatedBy: owned.userId,
                    shareExpiresAt: expiresAt,
                    shareCanControl: canControl,
                },
            },
            { new: true },
        );
        if (!updated) {
            return NextResponse.json({ error: 'Bot instance not found' }, { status: 404 });
        }

        return NextResponse.json(
            {
                enabled: true,
                token,
                path: `/share/${token}`,
                createdAt: now.toISOString(),
                expiresAt: expiresAt ? expiresAt.toISOString() : null,
                canControl,
            },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Error creating instance share:', error);
        return NextResponse.json({ error: 'Failed to create share link' }, { status: 500 });
    }
}

export async function DELETE(
    _request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await params;
        const owned = await requireOwner(id);
        if ('error' in owned) return owned.error;

        await BotInstance.updateOne(
            { _id: id },
            {
                $set: { shareEnabled: false, shareCanControl: false },
                $unset: { shareTokenHash: 1, shareExpiresAt: 1 },
            },
        );
        return NextResponse.json(
            { enabled: false, canControl: false },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Error revoking instance share:', error);
        return NextResponse.json({ error: 'Failed to revoke share link' }, { status: 500 });
    }
}

/** Update the permission of an existing share link (no new token needed). */
export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ id: string }> },
) {
    try {
        const { id } = await params;
        const owned = await requireOwner(id);
        if ('error' in owned) return owned.error;

        const body = await request.json().catch(() => ({}));
        if (typeof body?.canControl !== 'boolean') {
            return NextResponse.json({ error: 'canControl must be a boolean' }, { status: 400 });
        }
        if (owned.instance.shareEnabled !== true) {
            return NextResponse.json({ error: 'Sharing is not active' }, { status: 409 });
        }

        await BotInstance.updateOne(
            { _id: id },
            { $set: { shareCanControl: body.canControl } },
        );
        return NextResponse.json(
            {
                enabled: true,
                createdAt: owned.instance.shareCreatedAt ?? null,
                expiresAt: owned.instance.shareExpiresAt ?? null,
                canControl: body.canControl,
            },
            { headers: { 'Cache-Control': 'no-store' } },
        );
    } catch (error) {
        console.error('Error updating instance share permission:', error);
        return NextResponse.json({ error: 'Failed to update share permission' }, { status: 500 });
    }
}
