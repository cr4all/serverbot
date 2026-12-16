import { NextResponse } from 'next/server';
import BotInstance from '@/models/BotInstance';
import { findSharedInstance, toPublicInstance } from '@/lib/instanceShare';
import { normalizeFilterConfig, validateFilterConfig } from '@/lib/botInstanceFilters';
import {
    checkStartAllowed,
    notifyMainbotStatus,
    validateLocale,
} from '@/lib/botInstanceService';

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

/**
 * Shared link control endpoint. Anyone holding a valid share token may edit the
 * instance config and start/stop it.
 */
export async function PATCH(
    request: Request,
    { params }: { params: Promise<{ token: string }> },
) {
    try {
        const { token } = await params;
        const instance = await findSharedInstance(token);
        if (!instance) {
            return NextResponse.json({ error: 'Share link not found or expired' }, { status: 404 });
        }
        if (instance.shareCanControl !== true) {
            return NextResponse.json(
                { error: 'This share link is read-only' },
                { status: 403 },
            );
        }

        const body = await request.json().catch(() => ({}));
        const update: Record<string, unknown> = {};

        if (typeof body?.name === 'string' && body.name.trim()) {
            update.name = body.name.trim();
        }
        if (typeof body?.lastBalance === 'number' && Number.isFinite(body.lastBalance)) {
            update.lastBalance = body.lastBalance;
        }

        const localeErr = validateLocale(body?.config);
        if (localeErr) {
            return NextResponse.json({ error: localeErr.error }, { status: localeErr.status });
        }

        if (body?.config && typeof body.config === 'object') {
            const config = normalizeFilterConfig(body.config as Record<string, unknown>);
            const filterCheck = validateFilterConfig(config);
            if (!filterCheck.ok) {
                return NextResponse.json({ error: filterCheck.error }, { status: 400 });
            }
            const botTier = (instance.botId as { botTier?: string } | null)?.botTier;
            if (botTier === 'free') {
                delete (config as Record<string, unknown>).licenseKey;
            }
            update.config = config;
        }

        const requestedStatus = body?.status ? String(body.status).toUpperCase() : '';
        if (requestedStatus) {
            if (requestedStatus !== 'RUNNING' && requestedStatus !== 'STOPPED') {
                return NextResponse.json(
                    { error: 'status must be RUNNING or STOPPED' },
                    { status: 400 },
                );
            }
            if (requestedStatus === 'RUNNING') {
                const blocked = await checkStartAllowed({ _id: instance._id }, false);
                if (blocked) {
                    return NextResponse.json(
                        blocked.code
                            ? { error: blocked.error, code: blocked.code }
                            : { error: blocked.error },
                        { status: blocked.status },
                    );
                }
            }
            update.status = requestedStatus;
        }

        const updated = await BotInstance.findByIdAndUpdate(
            instance._id,
            { $set: update },
            { new: true, runValidators: true },
        ).populate(
            'botId',
            'name type subtype configParams defaultConfig botTier templateStatus',
        );

        if (!updated) {
            return NextResponse.json({ error: 'Bot instance not found' }, { status: 404 });
        }

        if (requestedStatus) {
            try {
                const res = await notifyMainbotStatus(String(updated._id), requestedStatus);
                if (!res.ok) {
                    return NextResponse.json(
                        { error: 'Failed to update bot instance on bot server' },
                        { status: 502 },
                    );
                }
            } catch (error) {
                console.error('Failed to reach mainbot', error);
                return NextResponse.json(
                    { error: 'Bot server is not reachable' },
                    { status: 502 },
                );
            }
        }

        return NextResponse.json(toPublicInstance(updated), {
            headers: { 'Cache-Control': 'no-store' },
        });
    } catch (error) {
        console.error('Error updating shared instance:', error);
        return NextResponse.json({ error: 'Failed to update shared instance' }, { status: 500 });
    }
}
