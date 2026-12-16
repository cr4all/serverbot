import crypto from 'crypto';
import connectDB from '@/lib/db';
import BotInstance from '@/models/BotInstance';
import '@/models/Bot';

export const SHARE_TOKEN_PREFIX = 'bti_';

/** Generate a high-entropy bearer token for a public instance link. */
export function generateShareToken(): string {
    return `${SHARE_TOKEN_PREFIX}${crypto.randomBytes(32).toString('base64url')}`;
}

/** Store only the SHA-256 hash of a share token. */
export function hashShareToken(token: unknown): string {
    return crypto.createHash('sha256').update(String(token ?? '').trim()).digest('hex');
}

/** Normalize user input before hashing (accepts full URLs too). */
export function normalizeShareToken(raw: unknown): string {
    const s = String(raw ?? '').trim();
    if (!s) return '';
    const marker = '/share/';
    const idx = s.indexOf(marker);
    if (idx >= 0) return s.slice(idx + marker.length).split(/[?#]/)[0].trim();
    return s;
}

/** Find an instance by share token. Returns null when revoked/expired/unknown. */
export async function findSharedInstance(token: unknown) {
    const normalized = normalizeShareToken(token);
    if (!normalized) return null;
    await connectDB();
    const now = new Date();
    return BotInstance.findOne({
        shareTokenHash: hashShareToken(normalized),
        shareEnabled: true,
        $or: [{ shareExpiresAt: null }, { shareExpiresAt: { $gt: now } }],
    }).populate(
        'botId',
        'name type subtype configParams defaultConfig botTier templateStatus',
    );
}

export function shareExpiryFromDays(days: unknown): Date | null {
    const n = Number(days);
    if (!Number.isFinite(n) || n <= 0) return null;
    return new Date(Date.now() + Math.floor(n) * 24 * 60 * 60 * 1000);
}

/** Public-safe instance shape. Never exposes user/owner id or share hash. */
export function toPublicInstance(instance: unknown) {
    if (!instance || typeof instance !== 'object') return null;
    const i = instance as Record<string, unknown>;
    const bot = i.botId;
    const botTemplateName =
        bot && typeof bot === 'object'
            ? String((bot as Record<string, unknown>).name ?? '')
            : '';
    const botRef =
        bot && typeof bot === 'object'
            ? {
                  _id: String((bot as Record<string, unknown>)._id ?? ''),
                  name: botTemplateName,
                  type: (bot as Record<string, unknown>).type ?? '',
                  subtype: (bot as Record<string, unknown>).subtype ?? 0,
                  configParams: (bot as Record<string, unknown>).configParams ?? [],
                  defaultConfig: (bot as Record<string, unknown>).defaultConfig ?? {},
                  botTier: (bot as Record<string, unknown>).botTier ?? 'paid',
                  templateStatus: (bot as Record<string, unknown>).templateStatus ?? 'AVAILABLE',
              }
            : null;
    return {
        id: String(i._id ?? ''),
        name: String(i.name ?? ''),
        status: String(i.status ?? 'STOPPED'),
        createdAt: i.createdAt ?? null,
        lastHeartbeat: i.lastHeartbeat ?? null,
        lastBalance: typeof i.lastBalance === 'number' ? i.lastBalance : 0,
        config: (i.config as Record<string, unknown> | undefined) ?? {},
        botId: botRef,
        botTemplateName,
        share: {
            createdAt: i.shareCreatedAt ?? null,
            expiresAt: i.shareExpiresAt ?? null,
        },
        canControl: i.shareCanControl === true,
    };
}
