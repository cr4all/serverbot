export const ALLOWED_SPORTS = [
    'Soccer',
    'Soccer Corner',
    'Horse Racing',
    'Basketball',
    'Tennis',
    'Table Tennis',
    'Hockey',
    'Baseball',
    'Basketball Props',
    'Baseball Props',
    /** @deprecated prefer Basketball Props / Baseball Props; kept for existing configs */
    'Props',
    'Volleyball',
    'Handball',
    'Cricket',
    'Esports',
    'FIFA',
    'FIFA-tele-esports',
] as const;

/** Saved values stay unchanged; only the dashboard label differs. */
export const SPORT_LABELS: Record<string, string> = {
    FIFA: 'FIFA-tipchat',
};

export function sportLabel(sport: string): string {
    return SPORT_LABELS[sport] ?? sport;
}

export type AllowedSport = (typeof ALLOWED_SPORTS)[number];

export interface IBotTemplateRef {
    type?: string;
    subtype?: number;
    supportsTipFilters?: boolean;
    name?: string;
}

/** Autonomous / non–tip-driven templates (e.g. Polymarket Crypto) skip sports/odds/edge filters. */
export function templateSupportsTipFilters(template: IBotTemplateRef | null | undefined): boolean {
    if (!template) return true;
    if (template.supportsTipFilters === false) return false;
    if (template.supportsTipFilters === true) return true;
    const type = String(template.type ?? '').toUpperCase();
    if (type === 'POLYMARKET' && Number(template.subtype) === 1) return false;
    return true;
}

/** Bookie login, locale, stake, and tip filters — hidden for autonomous bots. */
export function templateUsesBookieConfig(template: IBotTemplateRef | null | undefined): boolean {
    return templateSupportsTipFilters(template);
}

/** Templates that start Chrome via worker-pool (`CHROME_POOLS`). */
const CHROME_POOL_TEMPLATE_TYPES = new Set(['BET365', 'MYSTAKE', 'SUPERBET', 'STOIXIMAN', 'NOVIBET', 'GOLDBET', 'CLOUDBET']);

export function templateUsesChromePool(template: IBotTemplateRef | null | undefined): boolean {
    if (!template) return false;
    const type = String(template.type ?? '').toUpperCase();
    if (CHROME_POOL_TEMPLATE_TYPES.has(type)) return true;
    const name = String(template.name ?? '').toLowerCase();
    return name.includes('novibet');
}

export const BOOKIE_TIP_FILTER_CONFIG_KEYS = [
    'minEdge',
    'maxEdge',
    'minOdds',
    'maxOdds',
    'sports',
    'username',
    'password',
    'locale',
    'stake',
    'stakeMode',
    'stakeMin',
    'stakeMax',
    'stakePercent',
] as const;

export function stripBookieAndTipFilterConfig(config: Record<string, unknown>): void {
    for (const key of BOOKIE_TIP_FILTER_CONFIG_KEYS) {
        delete config[key];
    }
}

const FILTER_NUMBER_KEYS = ['minEdge', 'maxEdge', 'minOdds', 'maxOdds', 'liveWaitRetries', 'valuebetRetryIntervalMs'] as const;
const ALLOWED_SPORT_SET = new Set<string>(ALLOWED_SPORTS);

function normalizeSportName(value: unknown): string {
    return String(value ?? '').trim().toLowerCase();
}

function isPlayerPropTip(tip: {
    sport?: string;
    period?: string;
    extra?: string;
}): boolean {
    const period = normalizeSportName(tip?.period);
    if (period === 'player props') return true;

    const sport = normalizeSportName(tip?.sport);
    if (sport !== 'baseball') return false;

    const extra = String(tip?.extra ?? '');
    if (!extra.includes('|')) return false;
    const parts = extra.split('|').map((p) => p.trim());
    if (parts.length < 2) return false;

    const label = parts[1].toLowerCase();
    const propKeywords = [
        'total bases',
        'single',
        'strikeout',
        'pitcher out',
        'hits allowed',
        'home run',
    ];
    return propKeywords.some((k) => label.includes(k));
}

function getMlbPlayerPropSkipReason(tip: {
    sport?: string;
    period?: string;
    extra?: string;
    outcome?: string;
}): string | null {
    if (normalizeSportName(tip?.sport) !== 'baseball') return null;
    if (!isPlayerPropTip(tip)) return null;

    const extra = String(tip?.extra ?? '').trim();
    const parts = extra.split('|').map((p) => p.trim());
    let side = String(parts[2] ?? '').trim().toLowerCase();
    if (!side) {
        const outcome = String(tip?.outcome ?? '').trim().toLowerCase();
        if (outcome.startsWith('over')) side = 'over';
        else if (outcome.startsWith('under')) side = 'under';
    }
    if (side === 'over') {
        return 'Tip skipped: MLB player prop over (under only)';
    }
    return null;
}

/** Normalize "Basketball Props" / "basketball-props" → comparable form. */
function normalizePropsFilterKey(allowedNorm: string): string {
    return allowedNorm.replace(/[\s_-]+/g, ' ').trim();
}

/** Tip sport Soccer_corner / football_corner — not plain Soccer. */
function isSoccerCornerSportName(tipNorm: string): boolean {
    const compact = normalizePropsFilterKey(tipNorm);
    return compact === 'soccer corner' || compact === 'football corner';
}

/** Dashboard chip for the Telegram esports spread feed. */
const FIFA_TELE_ESPORTS_FILTER = 'fifa tele esports';

/** channelName that identifies the tele-esports feed (tipchat sends none). */
const FIFA_TELE_CHANNEL_NAME = 'esportstipbot';

/** FIFA dashboard chip and tip sports esoccer / e-soccer / FIFA. */
function isFifaFamilySport(norm: string): boolean {
    const compact = normalizePropsFilterKey(norm);
    return compact === 'fifa' || compact === 'esoccer' || compact === 'e soccer';
}

function isFifaTeleTip(tip: { channelName?: string }): boolean {
    return String(tip?.channelName ?? '').trim().toLowerCase() === FIFA_TELE_CHANNEL_NAME;
}

/** FIFA-tipchat chip: FIFA-family tips that are NOT tele-esports. */
function isFifaTipchatTip(tip: { sport?: string; channelName?: string }): boolean {
    return isFifaFamilySport(normalizeSportName(tip?.sport)) && !isFifaTeleTip(tip);
}

function sportMatchesAllowed(
    allowedSports: string[],
    tip: { sport?: string; period?: string; extra?: string; channelName?: string }
): boolean {
    const tipNorm = normalizeSportName(tip?.sport);
    const playerProp = isPlayerPropTip(tip);

    for (const allowed of allowedSports) {
        const allowedNorm = normalizePropsFilterKey(normalizeSportName(allowed));

        // Legacy: any player props tip
        if (allowedNorm === 'props') {
            if (playerProp) return true;
            continue;
        }

        // Sport-scoped props: "basketball props" / "baseball props"
        if (allowedNorm.endsWith(' props')) {
            const sportPart = allowedNorm.slice(0, -' props'.length).trim();
            if (playerProp && tipNorm && tipNorm === sportPart) return true;
            continue;
        }

        // Player-prop tips only match Props / "<Sport> Props", never plain sport chips
        if (playerProp) continue;

        if (!tipNorm) continue;

        // FIFA-family chips are resolved BEFORE the generic equality check:
        // tele-esports tips also carry sport "FIFA", so `allowedNorm === tipNorm`
        // would otherwise let them pass the FIFA-tipchat chip.
        // NOTE: must `continue` on a non-match so a later allowed chip
        // (e.g. ["FIFA", "FIFA-tele-esports"]) is still evaluated.
        if (allowedNorm === FIFA_TELE_ESPORTS_FILTER) {
            if (isFifaTeleTip(tip)) return true;
            continue;
        }
        if (allowedNorm === 'fifa tipchat' || isFifaFamilySport(allowedNorm)) {
            if (isFifaTipchatTip(tip)) return true;
            continue;
        }

        if (allowedNorm === tipNorm) return true;
        if (allowedNorm === 'soccer corner' && isSoccerCornerSportName(tipNorm)) {
            return true;
        }
        if (allowedNorm === 'horse racing' && normalizePropsFilterKey(tipNorm) === 'horse racing') {
            return true;
        }
        if (
            (allowedNorm === 'soccer' || allowedNorm === 'football') &&
            (tipNorm === 'soccer' || tipNorm === 'football')
        ) {
            return true;
        }
        const esportsTips = new Set([
            'counter-strike', 'dota 2', 'league of legends', 'valorant', 'esports', 'e-sports',
            'e-soccer', 'esoccer', 'e-basketball', 'ebasketball',
        ]);
        if (allowedNorm === 'esports' && esportsTips.has(tipNorm)) return true;
    }

    return false;
}

function parseOptionalNumber(value: unknown): number | undefined {
    if (value === '' || value === undefined || value === null) return undefined;
    const n = Number(value);
    return Number.isFinite(n) ? n : NaN;
}

export function normalizeFilterConfig(config: Record<string, unknown>): Record<string, unknown> {
    const out = { ...config };

    for (const key of FILTER_NUMBER_KEYS) {
        const parsed = parseOptionalNumber(out[key]);
        if (parsed === undefined) {
            delete out[key];
        } else if (Number.isNaN(parsed)) {
            out[key] = NaN;
        } else {
            out[key] = parsed;
        }
    }

    if ('sports' in out) {
        const raw = out.sports;
        if (!Array.isArray(raw)) {
            delete out.sports;
        } else {
            const sports = [...new Set(raw.map(String).filter((s) => ALLOWED_SPORT_SET.has(s)))];
            if (sports.length === 0) {
                delete out.sports;
            } else {
                out.sports = sports;
            }
        }
    }

    return out;
}

export function validateFilterConfig(
    config: Record<string, unknown>
): { ok: true } | { ok: false; error: string } {
    for (const key of FILTER_NUMBER_KEYS) {
        const v = config[key];
        if (v === undefined) continue;
        if (typeof v !== 'number' || Number.isNaN(v)) {
            return { ok: false, error: `Invalid ${key}: must be a number` };
        }
    }

    const minEdge = config.minEdge as number | undefined;
    const maxEdge = config.maxEdge as number | undefined;
    if (minEdge !== undefined && minEdge < 0) {
        return { ok: false, error: 'minEdge must be >= 0' };
    }
    if (maxEdge !== undefined && maxEdge < 0) {
        return { ok: false, error: 'maxEdge must be >= 0' };
    }
    if (minEdge !== undefined && maxEdge !== undefined && maxEdge < minEdge) {
        return { ok: false, error: 'maxEdge must be >= minEdge' };
    }

    const minOdds = config.minOdds as number | undefined;
    const maxOdds = config.maxOdds as number | undefined;
    if (minOdds !== undefined && minOdds < 1) {
        return { ok: false, error: 'minOdds must be >= 1.0' };
    }
    if (maxOdds !== undefined && maxOdds < 1) {
        return { ok: false, error: 'maxOdds must be >= 1.0' };
    }
    if (minOdds !== undefined && maxOdds !== undefined && maxOdds < minOdds) {
        return { ok: false, error: 'maxOdds must be >= minOdds' };
    }

    const liveWaitRetries = config.liveWaitRetries as number | undefined;
    if (liveWaitRetries !== undefined) {
        if (!Number.isInteger(liveWaitRetries) || liveWaitRetries < 1) {
            return { ok: false, error: 'liveWaitRetries must be an integer >= 1' };
        }
    }

    const valuebetRetryIntervalMs = config.valuebetRetryIntervalMs as number | undefined;
    if (valuebetRetryIntervalMs !== undefined) {
        if (!Number.isInteger(valuebetRetryIntervalMs) || valuebetRetryIntervalMs < 1000) {
            return { ok: false, error: 'valuebetRetryIntervalMs must be an integer >= 1000' };
        }
    }

    if (config.sports !== undefined) {
        if (!Array.isArray(config.sports)) {
            return { ok: false, error: 'sports must be an array' };
        }
        for (const s of config.sports) {
            if (!ALLOWED_SPORT_SET.has(String(s))) {
                return { ok: false, error: `Invalid sport: ${s}` };
            }
        }
    }

    return { ok: true };
}

export function formatFilterSummary(config: Record<string, unknown>): string | null {
    const parts: string[] = [];

    const minEdge = config.minEdge as number | undefined;
    const maxEdge = config.maxEdge as number | undefined;
    if (minEdge !== undefined && maxEdge !== undefined) {
        parts.push(`Edge ${minEdge}–${maxEdge}%`);
    } else if (minEdge !== undefined) {
        parts.push(`Edge ≥${minEdge}%`);
    } else if (maxEdge !== undefined) {
        parts.push(`Edge ≤${maxEdge}%`);
    }

    const minOdds = config.minOdds as number | undefined;
    const maxOdds = config.maxOdds as number | undefined;
    if (minOdds !== undefined && maxOdds !== undefined) {
        parts.push(`Odds ${minOdds}–${maxOdds}`);
    } else if (minOdds !== undefined) {
        parts.push(`Odds ≥${minOdds}`);
    } else if (maxOdds !== undefined) {
        parts.push(`Odds ≤${maxOdds}`);
    }

    const liveWaitRetries = config.liveWaitRetries as number | undefined;
    if (liveWaitRetries !== undefined) {
        parts.push(`Live wait / retry ×${liveWaitRetries}`);
    }

    const valuebetRetryIntervalMs = config.valuebetRetryIntervalMs as number | undefined;
    if (valuebetRetryIntervalMs !== undefined) {
        parts.push(`Retry interval ${Math.round(valuebetRetryIntervalMs / 1000)}s`);
    }

    const sports = config.sports as string[] | undefined;
    if (sports?.length) {
        parts.push(sports.map(sportLabel).join(', '));
    }

    return parts.length > 0 ? parts.join(' · ') : null;
}

/** Map tip fields (percent, odds, sport) to instance filter config. Used at runtime in mainbot. */
export function getTipFilterSkipReason(
    tip: {
        percent?: number;
        edge?: number;
        odds?: unknown;
        sport?: string;
        period?: string;
        extra?: string;
        channelName?: string;
        isLive?: boolean;
        opbookmaker?: string;
        payload?: { kind?: string };
    },
    config: Record<string, unknown>
): string | null {
    const mlbPropSkipReason = getMlbPlayerPropSkipReason(tip);
    if (mlbPropSkipReason) return mlbPropSkipReason;

    const hasEdgeFilter = config.minEdge != null || config.maxEdge != null;
    const hasOddsFilter = config.minOdds != null || config.maxOdds != null;
    const hasSportsFilter = Array.isArray(config.sports) && config.sports.length > 0;

    if (!hasEdgeFilter && !hasOddsFilter && !hasSportsFilter) {
        return null;
    }

    if (
        String(tip?.opbookmaker ?? '').toLowerCase() === 'copybot' &&
        String(tip?.payload?.kind ?? '').toUpperCase() === 'OPENBETS'
    ) {
        return null;
    }

    const edgeRaw = tip?.percent ?? tip?.edge;
    const edge = edgeRaw != null ? Number(edgeRaw) : NaN;

    if (hasEdgeFilter) {
        if (!Number.isFinite(edge)) {
            return 'Tip skipped: edge (percent) missing for instance filter';
        }
        const minEdge = config.minEdge as number | undefined;
        const maxEdge = config.maxEdge as number | undefined;
        if (minEdge != null && edge < minEdge) {
            return `Tip skipped: edge ${edge}% < minEdge ${minEdge}%`;
        }
        if (maxEdge != null && edge > maxEdge) {
            return `Tip skipped: edge ${edge}% > maxEdge ${maxEdge}%`;
        }
    }

    if (hasOddsFilter) {
        const rawOdds = tip?.odds;
        let odds: number | null = null;
        if (Array.isArray(rawOdds)) {
            const nums = rawOdds.map((x) => Number(x)).filter((n) => Number.isFinite(n) && n > 0);
            odds = nums.length ? nums.reduce((acc, n) => acc * n, 1) : null;
        } else if (rawOdds != null) {
            const n = Number(rawOdds);
            odds = Number.isFinite(n) && n > 0 ? n : null;
        }
        if (odds == null) {
            return 'Tip skipped: odds missing for instance filter';
        }
        const minOdds = config.minOdds as number | undefined;
        const maxOdds = config.maxOdds as number | undefined;
        if (minOdds != null && odds < minOdds && tip?.isLive !== true) {
            return `Tip skipped: odds ${odds} < minOdds ${minOdds}`;
        }
        if (maxOdds != null && odds > maxOdds) {
            return `Tip skipped: odds ${odds} > maxOdds ${maxOdds}`;
        }
    }

    if (hasSportsFilter) {
        if (!tip?.sport && !isPlayerPropTip(tip)) {
            return 'Tip skipped: sport missing for instance filter';
        }
        if (!sportMatchesAllowed(config.sports as string[], tip)) {
            const label = isPlayerPropTip(tip)
                ? `${String(tip?.sport ?? '').trim() || '?'} Props`
                : String(tip?.sport ?? '');
            return `Tip skipped: sport "${label}" not in allowed list`;
        }
    }

    return null;
}

export function tipMatchesInstanceFilters(
    tip: Parameters<typeof getTipFilterSkipReason>[0],
    config: Record<string, unknown>
): boolean {
    return getTipFilterSkipReason(tip, config) == null;
}
