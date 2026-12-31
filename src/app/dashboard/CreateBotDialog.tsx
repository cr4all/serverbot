'use client';

import { useState, useEffect } from 'react';
import { useSession } from 'next-auth/react';
import { IBotInstance } from '@/types';
import MessageDialog from '@/components/MessageDialog';
import TemplateStatsStrip from '@/components/TemplateStatsStrip';
import {
    ALLOWED_SPORTS,
    IBotTemplateRef,
    sportLabel,
    stripBookieAndTipFilterConfig,
    templateUsesBookieConfig,
    templateUsesChromePool,
} from '@/lib/botInstanceFilters';

interface CreateBotDialogProps {
    isOpen: boolean;
    onClose: () => void;
    onSuccess: () => void;
    initialData?: IBotInstance | null;
    /** When creating, skip template selection and open configure step with this template */
    preselectedBotId?: string | null;
    /** When set, edit is routed through the public share link instead of the owner APIs. */
    shareToken?: string;
}

const STEP_SELECT_TEMPLATE = 1;
const STEP_CONFIGURE_INSTANCE = 2;

const ALLOWED_LOCALES = ['COMMON', 'UNITED_KINGDOM', 'SPAIN', 'ITALY', 'GREECE', 'AUSTRALIA', 'FINLAND', 'BRAZIL', 'NETHERLANDS', 'CANADA'] as const;

const ALLOWED_BOT_TYPES = ['copybot', 'valuebot', 'tipsterbot'] as const;

function selectedBotTypes(raw: unknown): string[] {
    const tokens: unknown[] = [];
    const push = (value: unknown) => {
        if (value == null || value === '') return;
        if (Array.isArray(value)) {
            for (const item of value) push(item);
            return;
        }
        for (const part of String(value).split(/[,|]/)) {
            const t = part.trim();
            if (t) tokens.push(t);
        }
    };
    push(raw);
    const out: string[] = [];
    const seen = new Set<string>();
    for (const token of tokens) {
        const t = String(token ?? '').trim().toLowerCase();
        if (!(ALLOWED_BOT_TYPES as readonly string[]).includes(t) || seen.has(t)) continue;
        seen.add(t);
        out.push(t);
    }
    return out;
}

function normalizeBotTypesForForm(raw: unknown): string[] {
    const selected = selectedBotTypes(raw);
    return selected.length ? selected : ['copybot'];
}

type ChromePoolOption = { baseUrl: string; cdpHost: string; label?: string };

function chromePoolSelectValue(pool: { baseUrl?: string; cdpHost?: string }) {
    const baseUrl = String(pool?.baseUrl || '').replace(/\/$/, '');
    const cdpHost = String(pool?.cdpHost || '').trim();
    if (!baseUrl || !cdpHost) return '';
    return `${baseUrl}|${cdpHost}`;
}

function defaultConfig(overrides?: Record<string, unknown>) {
    return {
        username: '',
        password: '',
        locale: 'COMMON',
        licenseKey: '',
        stake: '',
        stakeMode: 'fixed',
        stakeMin: '',
        stakeMax: '',
        stakePercent: '',
        proxyType: '',
        proxyHost: '',
        proxyPort: '',
        proxyUsername: '',
        proxyPassword: '',
        chromeCdpHost: '',
        chromePoolBaseUrl: '',
        minEdge: '',
        maxEdge: '',
        minOdds: '',
        maxOdds: '',
        liveWaitRetries: '',
        valuebetRetryIntervalMs: '',
        sports: [] as string[],
        ...overrides,
    };
}

function configFromInstance(initialData: IBotInstance) {
    const c = initialData.config ?? {};
    return {
        ...defaultConfig(),
        ...c,
        username: c.username || '',
        password: c.password || '',
        locale: c.locale || 'COMMON',
        licenseKey: c.licenseKey || '',
        stake: c.stake != null ? String(c.stake) : '',
        stakeMode: c.stakeMode || 'fixed',
        stakeMin: c.stakeMin != null ? String(c.stakeMin) : '',
        stakeMax: c.stakeMax != null ? String(c.stakeMax) : '',
        stakePercent: c.stakePercent != null ? String(c.stakePercent) : '',
        proxyType: c.proxyType || '',
        proxyHost: c.proxyHost || '',
        proxyPort: c.proxyPort != null ? String(c.proxyPort) : '',
        proxyUsername: c.proxyUsername || '',
        proxyPassword: c.proxyPassword || '',
        chromeCdpHost: c.chromeCdpHost || '',
        chromePoolBaseUrl: c.chromePoolBaseUrl || '',
        minEdge: c.minEdge != null ? String(c.minEdge) : '',
        maxEdge: c.maxEdge != null ? String(c.maxEdge) : '',
        minOdds: c.minOdds != null ? String(c.minOdds) : '',
        maxOdds: c.maxOdds != null ? String(c.maxOdds) : '',
        liveWaitRetries: c.liveWaitRetries != null ? String(c.liveWaitRetries) : '',
        valuebetRetryIntervalMs: c.valuebetRetryIntervalMs != null ? String(c.valuebetRetryIntervalMs) : '',
        sports: Array.isArray(c.sports) ? c.sports : [],
        BOTTYPE: normalizeBotTypesForForm(c.BOTTYPE),
        VALUEBET_MODE: String(c.VALUEBET_MODE ?? 'single').trim().toLowerCase() === 'double' ? 'double' : 'single',
    };
}

function resolveBotTier(
    templates: { _id: unknown; botTier?: string }[],
    botId: string,
    initialData?: IBotInstance | null
): 'free' | 'paid' {
    const t = templates.find((x) => String(x._id) === String(botId));
    if (t?.botTier === 'free') return 'free';
    if (t?.botTier === 'paid') return 'paid';
    const bid = initialData?.botId;
    if (bid && typeof bid === 'object' && bid !== null && 'botTier' in bid) {
        const bt = (bid as { botTier?: string }).botTier;
        if (bt === 'free') return 'free';
        if (bt === 'paid') return 'paid';
    }
    return 'paid';
}

export default function CreateBotDialog({ isOpen, onClose, onSuccess, initialData, preselectedBotId, shareToken }: CreateBotDialogProps) {
    const { data: session } = useSession();
    const [step, setStep] = useState(STEP_SELECT_TEMPLATE);
    const [loading, setLoading] = useState(false);
    const [templatesLoading, setTemplatesLoading] = useState(false);
    const [templates, setTemplates] = useState<any[]>([]);
    const [messageDialog, setMessageDialog] = useState<{
        open: boolean;
        title: string;
        message: string;
        variant?: 'info' | 'warning' | 'danger' | 'success';
    }>({ open: false, title: '', message: '', variant: 'info' });
    const allowedLocales = [...ALLOWED_LOCALES];
    const [allowedSports, setAllowedSports] = useState<string[]>([...ALLOWED_SPORTS]);
    const [chromePools, setChromePools] = useState<ChromePoolOption[]>([]);
    const [formData, setFormData] = useState({
        botId: '',
        name: '',
        lastBalance: 0,
        config: defaultConfig(),
    });

    useEffect(() => {
        fetch('/api/config/allowed-sports')
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                if (Array.isArray(data?.sports) && data.sports.length > 0) {
                    setAllowedSports(data.sports.map(String));
                }
            })
            .catch(() => {});
    }, []);

    const chromePoolBookmaker = String(
        (
            templates.find((t) => String(t._id) === String(formData.botId)) ??
            (initialData?.botId && typeof initialData.botId === 'object' ? (initialData.botId as IBotTemplateRef) : undefined)
        )?.type ?? '',
    ).trim();

    useEffect(() => {
        if (!isOpen) return;
        const query = chromePoolBookmaker ? `?bookmaker=${encodeURIComponent(chromePoolBookmaker)}` : '';
        const endpoint = shareToken
            ? `/api/share/${encodeURIComponent(shareToken)}/chrome-pools${query}`
            : `/api/config/chrome-pools${query}`;
        fetch(endpoint)
            .then((res) => (res.ok ? res.json() : null))
            .then((data) => {
                setChromePools(
                    Array.isArray(data?.pools)
                        ? data.pools.filter((p: ChromePoolOption) => p?.baseUrl && p?.cdpHost)
                        : [],
                );
            })
            .catch(() => setChromePools([]));
    }, [isOpen, chromePoolBookmaker, shareToken]);

    useEffect(() => {
        if (isOpen) {
            if (shareToken) {
                const botRef =
                    initialData?.botId && typeof initialData.botId === 'object'
                        ? initialData.botId
                        : null;
                setTemplates(botRef ? [botRef] : []);
                setTemplatesLoading(false);
            } else {
                fetchTemplates();
            }
            if (initialData) {
                setStep(STEP_CONFIGURE_INSTANCE);
                setFormData({
                    botId: (initialData.botId as any)?._id || (initialData.botId as string),
                    name: initialData.name,
                    lastBalance: initialData.lastBalance,
                    config: configFromInstance(initialData),
                });
            } else if (preselectedBotId) {
                setStep(STEP_CONFIGURE_INSTANCE);
                setFormData({
                    botId: preselectedBotId,
                    name: '',
                    lastBalance: 0,
                    config: defaultConfig(),
                });
            } else {
                setStep(STEP_SELECT_TEMPLATE);
                setFormData({
                    botId: '',
                    name: '',
                    lastBalance: 0,
                    config: defaultConfig(),
                });
            }
        }
    }, [isOpen, initialData, preselectedBotId, shareToken]);

    const fetchTemplates = async () => {
        setTemplatesLoading(true);
        try {
            const res = await fetch('/api/bots');
            if (res.ok) {
                const data = await res.json();
                setTemplates(data);
            }
        } catch (e) {
            console.error(e);
        } finally {
            setTemplatesLoading(false);
        }
    };

    const handleChange = (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
        const { name, value } = e.target;
        const topLevelKeys = ['botId', 'name', 'lastBalance'];
        if (topLevelKeys.includes(name)) {
            setFormData((prev) => ({ ...prev, [name]: name === 'lastBalance' ? Number(value) : value }));
        } else {
            setFormData((prev) => ({
                ...prev,
                config: { ...prev.config, [name]: value },
            }));
        }
    };

    const handleChromePoolChange = (e: React.ChangeEvent<HTMLSelectElement>) => {
        const value = e.target.value;
        if (!value) {
            setFormData((prev) => ({
                ...prev,
                config: { ...prev.config, chromeCdpHost: '', chromePoolBaseUrl: '' },
            }));
            return;
        }
        const pool = chromePools.find((p) => chromePoolSelectValue(p) === value);
        setFormData((prev) => ({
            ...prev,
            config: {
                ...prev.config,
                chromeCdpHost: pool?.cdpHost || '',
                chromePoolBaseUrl: pool?.baseUrl || '',
            },
        }));
    };

    const toggleSport = (sport: string) => {
        setFormData((prev) => {
            const current = prev.config.sports ?? [];
            const sports = current.includes(sport)
                ? current.filter((s) => s !== sport)
                : [...current, sport];
            return { ...prev, config: { ...prev.config, sports } };
        });
    };

    const toggleBotType = (botType: string) => {
        setFormData((prev) => {
            const current = selectedBotTypes((prev.config as Record<string, unknown>).BOTTYPE);
            const BOTTYPE = current.includes(botType)
                ? current.filter((t) => t !== botType)
                : [...current, botType];
            return {
                ...prev,
                config: {
                    ...prev.config,
                    BOTTYPE,
                    ...(BOTTYPE.includes('valuebot') ? {} : { VALUEBET_MODE: 'single' as const }),
                },
            };
        });
    };

    const selectAllSports = () => {
        setFormData((prev) => ({
            ...prev,
            config: { ...prev.config, sports: [...allowedSports] },
        }));
    };

    const clearSports = () => {
        setFormData((prev) => ({
            ...prev,
            config: { ...prev.config, sports: [] },
        }));
    };

    const handleSubmit = async (e: React.FormEvent) => {
        e.preventDefault();
        setLoading(true);

        const submitTemplate =
            templates.find((t) => String(t._id) === String(formData.botId)) ??
            (initialData?.botId && typeof initialData.botId === 'object'
                ? (initialData.botId as IBotTemplateRef)
                : undefined);
        const usesBookieConfigOnSubmit = templateUsesBookieConfig(submitTemplate);

        if (
            usesBookieConfigOnSubmit &&
            !allowedLocales.includes(formData.config.locale as (typeof ALLOWED_LOCALES)[number])
        ) {
            setMessageDialog({
                open: true,
                title: 'Invalid locale',
                message: `Locale must be one of: ${allowedLocales.join(', ')}`,
                variant: 'warning',
            });
            setLoading(false);
            return;
        }

        try {
            let botIdToUse = formData.botId;

            // If creating and no template selected (and none exist), create dummy (Admin logic typically)
            // if (!botIdToUse && !initialData) {
            //     const newBot = await fetch('/api/bots', {
            //         method: 'POST',
            //         body: JSON.stringify({
            //             name: 'Standard Trading Bot',
            //             type: 'TRADING',
            //             version: '1.0.0',
            //             description: 'A standard trading bot template'
            //         })
            //     });
            //     const botData = await newBot.json();
            //     botIdToUse = botData._id;
            // }

            const url = shareToken
                ? `/api/share/${encodeURIComponent(shareToken)}`
                : initialData
                  ? `/api/bot-instances/${initialData._id}`
                  : '/api/bot-instances';

            const method = initialData ? 'PATCH' : 'POST';

            const selectedTemplate = submitTemplate;
            const configParams = selectedTemplate?.configParams ?? [];
            const config: Record<string, unknown> = { ...formData.config };
            if (resolveBotTier(templates, formData.botId, initialData) === 'free') {
                delete config.licenseKey;
                delete config.proxyType;
                delete config.proxyHost;
                delete config.proxyPort;
                delete config.proxyUsername;
                delete config.proxyPassword;
            }
            if (!usesBookieConfigOnSubmit) {
                stripBookieAndTipFilterConfig(config);
            } else {
                const stakeMode = String(config.stakeMode || 'fixed');
                config.stakeMode = stakeMode;
                if (stakeMode === 'range') {
                    delete config.stake;
                    delete config.stakePercent;
                    for (const key of ['stakeMin', 'stakeMax'] as const) {
                        const raw = config[key];
                        if (raw !== '' && raw !== undefined && raw !== null) {
                            config[key] = Number(raw);
                        } else {
                            delete config[key];
                        }
                    }
                } else if (stakeMode === 'balance_percent') {
                    delete config.stake;
                    delete config.stakeMin;
                    delete config.stakeMax;
                    const raw = config.stakePercent;
                    if (raw !== '' && raw !== undefined && raw !== null) {
                        config.stakePercent = Number(raw);
                    } else {
                        delete config.stakePercent;
                    }
                } else {
                    config.stakeMode = 'fixed';
                    delete config.stakeMin;
                    delete config.stakeMax;
                    delete config.stakePercent;
                    const rawStake = config.stake;
                    if (rawStake !== '' && rawStake !== undefined && rawStake !== null) {
                        config.stake = Number(rawStake);
                    } else {
                        delete config.stake;
                    }
                }
                for (const key of ['minEdge', 'maxEdge', 'minOdds', 'maxOdds', 'liveWaitRetries', 'valuebetRetryIntervalMs'] as const) {
                    const raw = config[key];
                    if (raw !== '' && raw !== undefined && raw !== null) {
                        config[key] = Number(raw);
                    } else {
                        delete config[key];
                    }
                }
                const sports = config.sports;
                if (Array.isArray(sports) && sports.length > 0) {
                    config.sports = sports;
                } else {
                    delete config.sports;
                }
            }
            for (const p of configParams) {
                const raw = config[p.paramName];
                if (p.paramName === 'BOTTYPE') {
                    config.BOTTYPE = normalizeBotTypesForForm(raw);
                    continue;
                }
                if (p.paramName === 'VALUEBET_MODE') {
                    const types = normalizeBotTypesForForm(config.BOTTYPE);
                    config.VALUEBET_MODE = types.includes('valuebot')
                        && String(raw ?? 'single').trim().toLowerCase() === 'double'
                        ? 'double'
                        : 'single';
                    continue;
                }
                if (p.dataType === 'number' && (raw !== '' && raw !== undefined && raw !== null)) {
                    config[p.paramName] = Number(raw);
                } else if (p.dataType === 'Boolean') {
                    config[p.paramName] = raw === true || raw === 'true';
                }
            }
            if (submitTemplate && !templateUsesChromePool(submitTemplate)) {
                delete config.chromeCdpHost;
                delete config.chromePoolBaseUrl;
            } else {
                const host = String(config.chromeCdpHost ?? '').trim();
                const base = String(config.chromePoolBaseUrl ?? '').replace(/\/$/, '');
                if (!host || !base) {
                    delete config.chromeCdpHost;
                    delete config.chromePoolBaseUrl;
                } else {
                    config.chromeCdpHost = host;
                    config.chromePoolBaseUrl = base;
                }
            }

            const body: any = {
                name: formData.name,
                config,
            };

            if (!initialData) {
                body.botId = botIdToUse;
                body.status = 'STOPPED';
            }

            const res = await fetch(url, {
                method,
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });

            if (res.ok) {
                onSuccess();
                onClose();
            } else {
                const err = await res.json().catch(() => ({}));
                setMessageDialog({
                    open: true,
                    title: initialData ? 'Update failed' : 'Create failed',
                    message: err?.error || `Failed to ${initialData ? 'update' : 'create'} bot instance.`,
                    variant: err?.code === 'BOT_TEMPLATE_MAINTENANCE' ? 'warning' : 'danger',
                });
            }
        } catch (e) {
            console.error(e);
            setMessageDialog({
                open: true,
                title: 'Request failed',
                message: 'Error creating/updating bot. Please try again.',
                variant: 'danger',
            });
        } finally {
            setLoading(false);
        }
    };

    if (!isOpen) return null;

    const selectedTemplate =
        templates.find((t) => String(t._id) === String(formData.botId)) ??
        (initialData?.botId && typeof initialData.botId === 'object' ? (initialData.botId as IBotTemplateRef & { _id?: unknown }) : undefined);
    const usesBookieConfig = templateUsesBookieConfig(selectedTemplate);
    const usesChromePool = templateUsesChromePool(selectedTemplate);
    const isFreeTier = resolveBotTier(templates, formData.botId, initialData) === 'free';
    const isCreateFlow = !initialData;
    const isAdmin = (session?.user as any)?.role === 'admin';

    const StepIndicator = () =>
        isCreateFlow ? (
            <div className="mb-6 flex items-center gap-2 rounded-lg bg-gray-100 p-2 dark:bg-gray-700/50" role="tablist" aria-label="Creation steps">
                <div
                    className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${
                        step === STEP_SELECT_TEMPLATE
                            ? 'bg-white text-blue-600 shadow-sm dark:bg-gray-800 dark:text-blue-400'
                            : 'text-gray-600 dark:text-gray-400'
                    }`}
                >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-current/10 text-xs font-bold">
                        {step > STEP_SELECT_TEMPLATE ? '✓' : '1'}
                    </span>
                    Choose Bot Template
                </div>
                <div className="h-4 w-px bg-gray-300 dark:bg-gray-600" aria-hidden />
                <div
                    className={`flex flex-1 items-center justify-center gap-2 rounded-md px-3 py-2 text-sm font-medium transition ${
                        step === STEP_CONFIGURE_INSTANCE
                            ? 'bg-white text-blue-600 shadow-sm dark:bg-gray-800 dark:text-blue-400'
                            : 'text-gray-600 dark:text-gray-400'
                    }`}
                >
                    <span className="flex h-6 w-6 items-center justify-center rounded-full bg-current/10 text-xs font-bold">2</span>
                    Configure
                </div>
            </div>
        ) : null;

    // Step 1: Select bot template (create flow only)
    if (isCreateFlow && step === STEP_SELECT_TEMPLATE) {
        return (
            <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
                onClick={(e) => e.target === e.currentTarget && onClose()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="dialog-title-step1"
            >
                <MessageDialog
                    open={messageDialog.open}
                    title={messageDialog.title}
                    message={messageDialog.message}
                    variant={messageDialog.variant}
                    onClose={() => setMessageDialog({ open: false, title: '', message: '', variant: 'info' })}
                />
                <div className="w-full max-w-lg rounded-xl bg-white shadow-2xl dark:bg-gray-800 max-h-[90vh] flex flex-col">
                    <div className="shrink-0 border-b border-gray-200 px-6 py-4 dark:border-gray-700">
                        <h2 id="dialog-title-step1" className="text-lg font-bold text-gray-900 dark:text-white">
                            Create New Bot
                        </h2>
                        <StepIndicator />
                    </div>
                    <div className="flex-1 overflow-y-auto px-6 py-4">
                        {templatesLoading ? (
                            <div className="flex flex-col items-center justify-center py-12 text-gray-500 dark:text-gray-400">
                                <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600 dark:border-gray-600 dark:border-t-blue-400" />
                                <p className="mt-3 text-sm">Loading templates…</p>
                            </div>
                        ) : templates.length === 0 ? (
                            <div className="rounded-xl border border-dashed border-gray-300 bg-gray-50 py-12 text-center dark:border-gray-600 dark:bg-gray-700/30">
                                <p className="text-sm font-medium text-gray-700 dark:text-gray-300">No templates available</p>
                                <p className="mt-1 text-sm text-gray-500 dark:text-gray-400">
                                    Contact an admin to get access to a bot template.
                                </p>
                            </div>
                        ) : (
                            <div className="space-y-3">
                                {templates.map((t) => {
                                    const isSelected = String(formData.botId) === String(t._id);
                                    const params = t.configParams ?? [];
                                    const isMaintenance =
                                        (t as { templateStatus?: 'AVAILABLE' | 'MAINTENANCE' }).templateStatus === 'MAINTENANCE';
                                    const isBlockedForUser = isMaintenance && !isAdmin;
                                    return (
                                        <div key={t._id}>
                                        <button
                                            type="button"
                                            onClick={() => {
                                                if (isBlockedForUser) {
                                                    setMessageDialog({
                                                        open: true,
                                                        title: 'Template unavailable',
                                                        message: 'This bot template is currently under maintenance.',
                                                        variant: 'warning',
                                                    });
                                                    return;
                                                }
                                                setFormData((prev) => ({
                                                    ...prev,
                                                    botId: t._id,
                                                    config: {
                                                        ...defaultConfig(),
                                                        ...(t.defaultConfig ?? {}),
                                                        BOTTYPE: normalizeBotTypesForForm(
                                                            (t.defaultConfig as { BOTTYPE?: unknown } | undefined)?.BOTTYPE
                                                        ),
                                                    },
                                                }));
                                            }}
                                            disabled={isBlockedForUser}
                                            className={`relative w-full rounded-xl border-2 p-4 text-left transition focus:outline-none focus:ring-2 focus:ring-blue-500 focus:ring-offset-2 dark:focus:ring-offset-gray-800 ${
                                                isSelected
                                                    ? 'border-blue-500 bg-blue-50/80 dark:border-blue-400 dark:bg-blue-900/25'
                                                    : 'border-gray-200 hover:border-gray-300 hover:bg-gray-50/80 dark:border-gray-600 dark:bg-gray-700/50 dark:hover:border-gray-500 dark:hover:bg-gray-700'
                                            } ${isBlockedForUser ? 'opacity-60 cursor-not-allowed' : ''}`}
                                            aria-pressed={isSelected}
                                        >
                                            {isSelected && (
                                                <span className="absolute right-3 top-3 rounded-full bg-blue-500 px-2 py-0.5 text-xs font-medium text-white dark:bg-blue-400">
                                                    Selected
                                                </span>
                                            )}
                                            <div className="pr-20 font-semibold text-gray-900 dark:text-white">{t.name}</div>
                                            {t.description && (
                                                <p className="mt-1 line-clamp-2 text-sm text-gray-600 dark:text-gray-400">{t.description}</p>
                                            )}
                                            <div className="mt-3 flex flex-wrap gap-1.5">
                                                <span className="rounded-md bg-gray-200/80 px-2 py-0.5 text-xs font-medium text-gray-700 dark:bg-gray-600 dark:text-gray-300">
                                                    {t.type}
                                                </span>
                                                {t.version && (
                                                    <span className="rounded-md bg-gray-200/80 px-2 py-0.5 text-xs text-gray-600 dark:bg-gray-600 dark:text-gray-400">
                                                        v{t.version}
                                                    </span>
                                                )}
                                                <span
                                                    className={`rounded-md px-2 py-0.5 text-xs font-semibold ${
                                                        isMaintenance
                                                            ? 'bg-red-200/80 text-red-800 dark:bg-red-900/30 dark:text-red-300'
                                                            : 'bg-emerald-200/80 text-emerald-800 dark:bg-emerald-900/30 dark:text-emerald-300'
                                                    }`}
                                                >
                                                    {isMaintenance ? 'Maintenance' : 'Available'}
                                                </span>
                                            </div>
                                            {params.length > 0 && (
                                                <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                                                    Parameters: {params.map((p: { paramName: string }) => p.paramName).join(', ')}
                                                </p>
                                            )}
                                            <div
                                                className="mt-3"
                                                onClick={(e) => e.stopPropagation()}
                                                onKeyDown={(e) => e.stopPropagation()}
                                            >
                                                <TemplateStatsStrip botId={String(t._id)} compact />
                                            </div>
                                        </button>
                                        </div>
                                    );
                                })}
                            </div>
                        )}
                    </div>
                    <div className="shrink-0 flex justify-between gap-3 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
                        <button
                            type="button"
                            onClick={onClose}
                            className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                        >
                            Cancel
                        </button>
                        <button
                            type="button"
                            onClick={() => setStep(STEP_CONFIGURE_INSTANCE)}
                            disabled={!formData.botId || templatesLoading}
                            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
                        >
                            Next: Configure instance
                        </button>
                    </div>
                </div>
            </div>
        );
    }

    // Preselected template: wait for template list before showing configure form
    if (isCreateFlow && step === STEP_CONFIGURE_INSTANCE && templatesLoading && formData.botId) {
        return (
            <div
                className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
                onClick={(e) => e.target === e.currentTarget && onClose()}
                role="dialog"
                aria-modal="true"
                aria-labelledby="dialog-loading-templates"
            >
                <div className="w-full max-w-sm rounded-xl bg-white p-8 shadow-2xl dark:bg-gray-800">
                    <h2 id="dialog-loading-templates" className="sr-only">
                        Loading bot template
                    </h2>
                    <div className="flex flex-col items-center text-gray-500 dark:text-gray-400">
                        <div className="h-8 w-8 animate-spin rounded-full border-2 border-gray-300 border-t-blue-600 dark:border-gray-600 dark:border-t-blue-400" />
                        <p className="mt-3 text-sm">Loading bot template…</p>
                    </div>
                </div>
            </div>
        );
    }

    // Step 2: Configure instance (or edit)
    return (
        <div
            className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
            onClick={(e) => e.target === e.currentTarget && onClose()}
            role="dialog"
            aria-modal="true"
            aria-labelledby="dialog-title-step2"
        >
            <MessageDialog
                open={messageDialog.open}
                title={messageDialog.title}
                message={messageDialog.message}
                variant={messageDialog.variant}
                onClose={() => setMessageDialog({ open: false, title: '', message: '', variant: 'info' })}
            />
            <div className="flex max-h-[90vh] w-full max-w-lg flex-col rounded-xl bg-white shadow-2xl dark:bg-gray-800">
                <div className="shrink-0 border-b border-gray-200 px-6 py-4 dark:border-gray-700">
                    <h2 id="dialog-title-step2" className="text-lg font-bold text-gray-900 dark:text-white">
                        {initialData ? 'Edit Bot Configuration' : 'Create New Bot'}
                    </h2>
                    <p className="mt-0.5 text-sm text-gray-500 dark:text-gray-400">
                        {initialData ? 'Update your instance settings.' : 'Configure name, credentials, and options.'}
                    </p>
                    <StepIndicator />
                </div>

                <form onSubmit={handleSubmit} className="flex flex-1 flex-col overflow-hidden">
                    <div className="flex-1 overflow-y-auto px-6 py-4">
                        <div className="space-y-5">
                            <section aria-labelledby="template-heading">
                                <h3 id="template-heading" className="sr-only">Selected template</h3>
                                <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Bot template</label>
                                <div className="mt-1.5 rounded-lg border border-gray-200 bg-gray-50 px-4 py-3 text-sm dark:border-gray-600 dark:bg-gray-700/50 dark:text-gray-300">
                                    {selectedTemplate ? (
                                        <span>
                                            <span className="font-medium">{selectedTemplate.name}</span>
                                        </span>
                                    ) : (
                                        <span className="text-gray-500">No template selected</span>
                                    )}
                                </div>
                                {!initialData && formData.botId && (
                                    <TemplateStatsStrip
                                        botId={formData.botId}
                                        compact
                                        className="mt-2"
                                    />
                                )}
                            </section>

                    {formData.botId && (() => {
                        const selected = templates.find((t) => String(t._id) === String(formData.botId));
                        const params = selected?.configParams;
                        if (!params?.length) return null;
                        return (
                            <div className="rounded-md border border-gray-200 bg-gray-50 p-3 dark:border-gray-600 dark:bg-gray-700/50">
                                <div className="mb-2 text-xs font-medium text-gray-500 dark:text-gray-400">Template config parameters</div>
                                <div className="space-y-3">
                                    {(isFreeTier
                                        ? params.filter(
                                              (p: { paramName: string }) =>
                                                  p.paramName !== 'licenseKey' &&
                                                  !['proxyType', 'proxyHost', 'proxyPort', 'proxyUsername', 'proxyPassword'].includes(
                                                      p.paramName
                                                  )
                                          )
                                        : params
                                    )
                                    .filter((p: { paramName: string }) => {
                                        if (p.paramName === 'stake') return false;
                                        if (p.paramName !== 'VALUEBET_MODE') return true;
                                        return selectedBotTypes((formData.config as Record<string, unknown>).BOTTYPE).includes('valuebot');
                                    })
                                    .map((p: { paramName: string; dataType: string; unionValues?: (string | number)[] }, i: number) => {
                                        const name = p.paramName;
                                        const val = (formData.config as Record<string, unknown>)[name];
                                        if (p.dataType === 'Boolean') {
                                            const boolVal = val === true || val === 'true';
                                            return (
                                                <div key={i}>
                                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">{p.paramName}</label>
                                                    <select
                                                        name={name}
                                                        value={boolVal ? 'true' : 'false'}
                                                        onChange={handleChange}
                                                        className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                                    >
                                                        <option value="false">No</option>
                                                        <option value="true">Yes</option>
                                                    </select>
                                                </div>
                                            );
                                        }
                                        const isUnion = p.dataType === 'UNION' || p.dataType === 'Union';
                                        if (isUnion && p.unionValues?.length && name === 'BOTTYPE') {
                                            const selected = selectedBotTypes(val);
                                            return (
                                                <div key={i}>
                                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">{p.paramName}</label>
                                                    <div className="mt-1.5 flex flex-col gap-1.5">
                                                        {p.unionValues.map((v) => {
                                                            const option = String(v);
                                                            const checked = selected.includes(option);
                                                            return (
                                                                <label key={option} className="flex items-center gap-2 text-sm text-gray-700 dark:text-gray-200">
                                                                    <input
                                                                        type="checkbox"
                                                                        checked={checked}
                                                                        onChange={() => toggleBotType(option)}
                                                                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                                                    />
                                                                    {option}
                                                                </label>
                                                            );
                                                        })}
                                                    </div>
                                                </div>
                                            );
                                        }
                                        if (isUnion && p.unionValues?.length) {
                                            return (
                                                <div key={i}>
                                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">{p.paramName}</label>
                                                    <select
                                                        name={name}
                                                        value={String(val ?? '')}
                                                        onChange={handleChange}
                                                        className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                                    >
                                                        <option value="">Select...</option>
                                                        {p.unionValues.map((v) => (
                                                            <option key={String(v)} value={String(v)}>{String(v)}</option>
                                                        ))}
                                                    </select>
                                                </div>
                                            );
                                        }
                                        if (p.dataType === 'number') {
                                            return (
                                                <div key={i}>
                                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">{p.paramName}</label>
                                                    <input
                                                        type="number"
                                                        name={name}
                                                        value={val !== undefined && val !== null && val !== '' ? Number(val) : ''}
                                                        onChange={handleChange}
                                                        className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                                    />
                                                </div>
                                            );
                                        }
                                        return (
                                            <div key={i}>
                                                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">{p.paramName}</label>
                                                <input
                                                    type="text"
                                                    name={name}
                                                    value={String(val ?? '')}
                                                    onChange={handleChange}
                                                    className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                                />
                                            </div>
                                        );
                                    })}
                                </div>
                            </div>
                        );
                    })()}

                    <div>
                        <label className="block text-sm font-medium text-gray-700 dark:text-gray-300">Instance Name</label>
                        <input
                            type="text"
                            name="name"
                            required
                            placeholder="My Cool Bot"
                            value={formData.name}
                            onChange={handleChange}
                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                        />
                    </div>
                    {!isFreeTier && (
                        <div className="sm:col-span-2">
                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">License Key</label>
                            <input
                                type="text"
                                name="licenseKey"
                                required
                                value={formData.config.licenseKey}
                                onChange={handleChange}
                                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                            />
                        </div>
                    )}

                    {usesChromePool && (
                    <div className="sm:col-span-2">
                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">
                            Chrome VPS
                        </label>
                        {(() => {
                            const pinnedValue =
                                formData.config.chromePoolBaseUrl && formData.config.chromeCdpHost
                                    ? chromePoolSelectValue({
                                          baseUrl: formData.config.chromePoolBaseUrl,
                                          cdpHost: formData.config.chromeCdpHost,
                                      })
                                    : '';
                            const pinnedMissing =
                                pinnedValue !== '' && !chromePools.some((p) => chromePoolSelectValue(p) === pinnedValue);
                            return (
                                <select
                                    name="chromePoolSelect"
                                    value={pinnedValue}
                                    onChange={handleChromePoolChange}
                                    className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                >
                                    <option value="">Auto (first available VPS)</option>
                                    {pinnedMissing && (
                                        <option value={pinnedValue}>{formData.config.chromeCdpHost}</option>
                                    )}
                                    {chromePools.map((p) => (
                                        <option key={chromePoolSelectValue(p)} value={chromePoolSelectValue(p)}>
                                            {p.label || p.cdpHost}
                                        </option>
                                    ))}
                                </select>
                            );
                        })()}
                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                            Which worker-pool server runs Chrome for this instance. Change applies the next time the bot starts.
                            {chromePools.length === 0
                                ? ' No VPS list loaded — check CHROME_POOLS on mainbot.'
                                : ''}
                        </p>
                    </div>
                    )}

                    {usesBookieConfig && (
                    <div className="border-t border-gray-200 pt-4 dark:border-gray-700">
                        <h3 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-200">Configuration</h3>

                        <div className="grid gap-4 sm:grid-cols-2">
                            
                            <div className="sm:col-span-2">
                                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Locale</label>
                                <select
                                    name="locale"
                                    value={formData.config.locale}
                                    onChange={handleChange}
                                    className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                >
                                    {allowedLocales.map((loc) => (
                                        <option key={loc} value={loc}>
                                            {loc}
                                        </option>
                                    ))}
                                </select>
                            </div>

                            <>
                                <div>
                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Username</label>
                                    <p className="mt-1 text-[12px] leading-snug text-gray-400 dark:text-gray-500">
                                        Enter the username, email, or phone number you use to log in to the bookie.
                                    </p>
                                    <input
                                        type="text"
                                        name="username"
                                        required
                                        value={formData.config.username}
                                        onChange={handleChange}
                                        className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                    />
                                </div>

                                <div>
                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Password</label>
                                    <p className="mt-1 text-[12px] leading-snug text-gray-400 dark:text-gray-500">
                                        Enter the password you use to log in to the bookie.
                                    </p>
                                    <input
                                        type="password"
                                        name="password"
                                        required
                                        value={formData.config.password}
                                        onChange={handleChange}
                                        className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                    />
                                </div>
                            </>

                            <div className="sm:col-span-2">
                                <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Stake Mode</label>
                                <select
                                    name="stakeMode"
                                    value={formData.config.stakeMode}
                                    onChange={handleChange}
                                    className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                >
                                    <option value="fixed">Fixed stake</option>
                                    <option value="range">Range stake (random min~max)</option>
                                    <option value="balance_percent">% of total balance</option>
                                </select>
                            </div>

                            {formData.config.stakeMode === 'fixed' && (
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Stake Amount</label>
                                    <input
                                        type="number"
                                        name="stake"
                                        step="any"
                                        min="0"
                                        placeholder="Input stake amount"
                                        value={formData.config.stake}
                                        onChange={handleChange}
                                        className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                    />
                                </div>
                            )}

                            {formData.config.stakeMode === 'range' && (
                                <div className="sm:col-span-2 grid gap-3 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Min Stake</label>
                                        <input
                                            type="number"
                                            name="stakeMin"
                                            step="any"
                                            min="0"
                                            placeholder="Minimum stake"
                                            value={formData.config.stakeMin}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Max Stake</label>
                                        <input
                                            type="number"
                                            name="stakeMax"
                                            step="any"
                                            min="0"
                                            placeholder="Maximum stake"
                                            value={formData.config.stakeMax}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                    </div>
                                    <p className="sm:col-span-2 text-xs text-gray-500 dark:text-gray-400">
                                        A random whole-number (integer) stake between min and max is used for each bet.
                                    </p>
                                </div>
                            )}

                            {formData.config.stakeMode === 'balance_percent' && (
                                <div className="sm:col-span-2">
                                    <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Stake (% of balance)</label>
                                    <input
                                        type="number"
                                        name="stakePercent"
                                        step="any"
                                        min="0"
                                        placeholder="e.g. 1.5"
                                        value={formData.config.stakePercent}
                                        onChange={handleChange}
                                        className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                    />
                                    <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                        Stake = total balance × percent / 100. Defaults to 1 until a balance is known.
                                    </p>
                                </div>
                            )}

                            <div className="sm:col-span-2 border-t border-gray-100 pt-4 dark:border-gray-700">
                                <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-200">Betting Filters</h4>
                                <p className="mb-3 text-xs text-gray-500 dark:text-gray-400">
                                    Leave fields empty to allow all. Sports: none selected = all sports allowed.
                                </p>
                                <div className="grid gap-3 sm:grid-cols-2">
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Min Edge (%)</label>
                                        <input
                                            type="number"
                                            name="minEdge"
                                            step="0.1"
                                            min="0"
                                            placeholder="e.g. 3"
                                            value={formData.config.minEdge}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Max Edge (%)</label>
                                        <input
                                            type="number"
                                            name="maxEdge"
                                            step="0.1"
                                            min="0"
                                            placeholder="optional"
                                            value={formData.config.maxEdge}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Min Odds</label>
                                        <input
                                            type="number"
                                            name="minOdds"
                                            step="0.01"
                                            min="1"
                                            placeholder="e.g. 1.50"
                                            value={formData.config.minOdds}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Max Odds</label>
                                        <input
                                            type="number"
                                            name="maxOdds"
                                            step="0.01"
                                            min="1"
                                            placeholder="e.g. 4.00"
                                            value={formData.config.maxOdds}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Live Wait Retries</label>
                                        <input
                                            type="number"
                                            name="liveWaitRetries"
                                            step="1"
                                            min="1"
                                            placeholder="default 60"
                                            value={formData.config.liveWaitRetries}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                            Bet365 live: line/odds poll attempts and failed-pick retry count (empty = 60).
                                        </p>
                                    </div>
                                    <div>
                                        <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Valuebet Retry Interval (ms)</label>
                                        <input
                                            type="number"
                                            name="valuebetRetryIntervalMs"
                                            step="1000"
                                            min="1000"
                                            placeholder="default 30000"
                                            value={formData.config.valuebetRetryIntervalMs}
                                            onChange={handleChange}
                                            className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                        />
                                        <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                            Timer interval for retry-list processing when no new tips (empty = 30000).
                                        </p>
                                    </div>
                                    <div className="sm:col-span-2">
                                        <div className="mb-2 flex items-center justify-between">
                                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Sports</label>
                                            <div className="flex gap-2">
                                                <button
                                                    type="button"
                                                    onClick={selectAllSports}
                                                    className="text-xs text-blue-600 hover:underline dark:text-blue-400"
                                                >
                                                    Select All
                                                </button>
                                                <button
                                                    type="button"
                                                    onClick={clearSports}
                                                    className="text-xs text-gray-500 hover:underline dark:text-gray-400"
                                                >
                                                    Clear All
                                                </button>
                                            </div>
                                        </div>
                                        <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
                                            {allowedSports.map((sport) => (
                                                <label
                                                    key={sport}
                                                    className="flex cursor-pointer items-center gap-2 rounded-md border border-gray-200 px-2 py-1.5 text-sm dark:border-gray-600"
                                                >
                                                    <input
                                                        type="checkbox"
                                                        checked={(formData.config.sports ?? []).includes(sport)}
                                                        onChange={() => toggleSport(sport)}
                                                        className="rounded border-gray-300 text-blue-600 focus:ring-blue-500 dark:border-gray-600"
                                                    />
                                                    <span className="text-gray-700 dark:text-gray-300">{sportLabel(sport)}</span>
                                                </label>
                                            ))}
                                        </div>
                                        <p className="mt-2 text-xs text-gray-500 dark:text-gray-400">
                                            FIFA-tipchat: original FIFA feed. FIFA-tele-esports: Telegram esports spread feed.
                                        </p>
                                    </div>
                                </div>
                            </div>

                            {!isFreeTier && (
                                <div className="sm:col-span-2 border-t border-gray-100 pt-4 dark:border-gray-700">
                                    <h4 className="mb-2 text-sm font-semibold text-gray-900 dark:text-gray-200">Proxy</h4>

                                    <p className="mb-3 text-sm text-red-600 dark:text-red-400">
                                        Configure this only if you have your own proxy.
                                    </p>

                                    <div className="grid gap-3 sm:grid-cols-2">
                                        <div className="sm:col-span-2">
                                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Proxy Type</label>
                                            <select
                                                name="proxyType"
                                                value={formData.config.proxyType}
                                                onChange={handleChange}
                                                className="mt-1 block w-full rounded-md border border-gray-300 bg-white px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                            >
                                                <option value="">None</option>
                                                <option value="HTTP">HTTP</option>
                                                <option value="SOCKS5">SOCKS5</option>
                                            </select>
                                        </div>

                                        <div>
                                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Proxy Host/IP</label>
                                            <input
                                                type="text"
                                                name="proxyHost"
                                                placeholder="proxy.example.com or 1.2.3.4"
                                                value={formData.config.proxyHost}
                                                onChange={handleChange}
                                                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Proxy Port</label>
                                            <input
                                                type="number"
                                                name="proxyPort"
                                                placeholder="8080"
                                                value={formData.config.proxyPort}
                                                onChange={handleChange}
                                                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Proxy Username</label>
                                            <input
                                                type="text"
                                                name="proxyUsername"
                                                placeholder="optional"
                                                value={formData.config.proxyUsername}
                                                onChange={handleChange}
                                                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                            />
                                        </div>

                                        <div>
                                            <label className="block text-xs font-medium text-gray-500 dark:text-gray-400">Proxy Password</label>
                                            <input
                                                type="password"
                                                name="proxyPassword"
                                                placeholder="optional"
                                                value={formData.config.proxyPassword}
                                                onChange={handleChange}
                                                className="mt-1 block w-full rounded-md border border-gray-300 px-3 py-2 text-sm shadow-sm dark:bg-gray-700 dark:border-gray-600 dark:text-white"
                                            />
                                        </div>
                                    </div>
                                </div>
                            )}
                        </div>
                    </div>
                    )}
                        </div>
                    </div>

                    <div className="shrink-0 flex justify-between gap-3 border-t border-gray-200 px-6 py-4 dark:border-gray-700">
                        <div className="flex gap-2">
                            {!initialData && (
                                <button
                                    type="button"
                                    onClick={() => setStep(STEP_SELECT_TEMPLATE)}
                                    className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                                >
                                    Back
                                </button>
                            )}
                            <button
                                type="button"
                                onClick={onClose}
                                className="rounded-lg border border-gray-300 px-4 py-2.5 text-sm font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:text-gray-300 dark:hover:bg-gray-700"
                            >
                                Cancel
                            </button>
                        </div>
                        <button
                            type="submit"
                            disabled={loading}
                            className="rounded-lg bg-blue-600 px-4 py-2.5 text-sm font-medium text-white hover:bg-blue-700 disabled:opacity-50 dark:bg-blue-500 dark:hover:bg-blue-600"
                        >
                            {loading ? 'Saving…' : (initialData ? 'Update Bot' : 'Create Bot')}
                        </button>
                    </div>
                </form>
            </div>
        </div>
    );
}
