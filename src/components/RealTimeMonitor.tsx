'use client';

import { useEffect, useState, useRef } from 'react';
import { useSession } from 'next-auth/react';
import { io, Socket } from 'socket.io-client';
import he from 'he';

interface RealTimeMonitorProps {
    instanceId: string;
    /** When false, admin manual settlement button is disabled. */
    isInstanceRunning?: boolean;
    /** Public share view: hides balance/admin actions and uses share APIs. */
    publicMode?: boolean;
    /** Share token used for live log/tip subscription. */
    shareToken?: string;
    /** Override bet history endpoint. */
    betHistoryApi?: string;
}

interface LogEntry {
    timestamp: string;
    level: string;
    message: string;
}

type SettlementResult = 'WON' | 'LOST' | 'DRAW' | 'VOID' | 'HALF_WON' | 'HALF_LOST' | 'CASHOUT';

interface BetSettlement {
    status?: 'PENDING' | 'SETTLED' | 'UNKNOWN' | 'CANCELLED';
    result?: SettlementResult | string | null;
    profit?: number | null;
    raw?: { mock?: boolean } | null;
}

type SettlementDisplayKind =
    | 'none'
    | 'pending'
    | 'won'
    | 'lost'
    | 'draw'
    | 'void'
    | 'half_won'
    | 'half_lost'
    | 'cashout'
    | 'unknown'
    | 'cancelled'
    | 'settled';

function resolveSettlementDisplay(settlement?: BetSettlement): { kind: SettlementDisplayKind; label: string } {
    if (!settlement) return { kind: 'none', label: '—' };

    const result = settlement.result?.toString().toUpperCase();
    if (result) {
        switch (result) {
            case 'WON':
                return { kind: 'won', label: 'Won' };
            case 'LOST':
                return { kind: 'lost', label: 'Lost' };
            case 'DRAW':
                return { kind: 'draw', label: 'Draw' };
            case 'VOID':
                return { kind: 'void', label: 'Void' };
            case 'HALF_WON':
                return { kind: 'half_won', label: 'Half won' };
            case 'HALF_LOST':
                return { kind: 'half_lost', label: 'Half lost' };
            case 'CASHOUT':
                return { kind: 'cashout', label: 'Cash out' };
        }
    }

    switch (settlement.status) {
        case 'PENDING':
            return { kind: 'pending', label: 'Pending settlement' };
        case 'SETTLED':
            return { kind: 'settled', label: 'Settled' };
        case 'UNKNOWN':
            return { kind: 'unknown', label: 'Unknown' };
        case 'CANCELLED':
            return { kind: 'cancelled', label: 'Cancelled' };
        default:
            return { kind: 'none', label: '—' };
    }
}

const SETTLEMENT_ICON_STYLES: Record<SettlementDisplayKind, string> = {
    none: 'bg-gray-100 text-gray-400 dark:bg-gray-800 dark:text-gray-500',
    pending: 'bg-amber-100 text-amber-600 dark:bg-amber-900/50 dark:text-amber-400',
    won: 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400',
    lost: 'bg-red-100 text-red-600 dark:bg-red-900/50 dark:text-red-400',
    draw: 'bg-slate-100 text-slate-600 dark:bg-slate-800 dark:text-slate-400',
    void: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
    half_won: 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-300 dark:bg-emerald-950/40 dark:text-emerald-300 dark:ring-emerald-700',
    half_lost: 'bg-red-50 text-red-700 ring-1 ring-red-300 dark:bg-red-950/40 dark:text-red-300 dark:ring-red-700',
    cashout: 'bg-sky-100 text-sky-600 dark:bg-sky-900/50 dark:text-sky-400',
    unknown: 'bg-gray-100 text-gray-500 dark:bg-gray-800 dark:text-gray-400',
    cancelled: 'bg-orange-100 text-orange-600 dark:bg-orange-900/50 dark:text-orange-400',
    settled: 'bg-blue-100 text-blue-600 dark:bg-blue-900/50 dark:text-blue-400',
};

function SettlementStatusIcon({ settlement, isMock }: { settlement?: BetSettlement; isMock?: boolean }) {
    const { kind, label } = resolveSettlementDisplay(settlement);
    const title = isMock ? `${label} (mock)` : label;

    const icon = (() => {
        switch (kind) {
            case 'pending':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-13a.75.75 0 00-1.5 0v5c0 .414.336.75.75.75h4a.75.75 0 000-1.5h-3.25V5z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'won':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 17a.75.75 0 01-.75-.75V5.612L6.29 8.77a.75.75 0 01-1.06-1.06l4.25-4.25a.75.75 0 011.06 0l4.25 4.25a.75.75 0 11-1.06 1.06l-2.96-2.96V16.25A.75.75 0 0110 17z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'lost':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 3a.75.75 0 01.75.75v10.638l2.96-2.96a.75.75 0 111.06 1.06l-4.25 4.25a.75.75 0 01-1.06 0l-4.25-4.25a.75.75 0 111.06-1.06l2.96 2.96V3.75A.75.75 0 0110 3z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'draw':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path fillRule="evenodd" d="M4 10a.75.75 0 01.75-.75h10.5a.75.75 0 010 1.5H4.75A.75.75 0 014 10z" clipRule="evenodd" />
                    </svg>
                );
            case 'void':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zM7.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-2.72 2.72a.75.75 0 101.06 1.06L10 11.06l2.72 2.72a.75.75 0 101.06-1.06L11.06 10l2.72-2.72a.75.75 0 00-1.06-1.06L10 8.94 7.28 7.22z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'half_won':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-10.25a.75.75 0 00-1.5 0v4.19l-2.22 2.22a.75.75 0 101.06 1.06l2.72-2.72A.75.75 0 0010.75 7.75z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'half_lost':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zm.75-7.75a.75.75 0 00-1.5 0v4.19l2.22 2.22a.75.75 0 11-1.06 1.06l-2.72-2.72A.75.75 0 0110.75 10.25z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'cashout':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path d="M10.75 10.75a.75.75 0 11-1.5 0 .75.75 0 011.5 0z" />
                        <path
                            fillRule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zm1-12.25a.75.75 0 00-1.5 0v1.086c-.87.14-1.5.78-1.5 1.664 0 .966.784 1.75 1.75 1.75h1.5a.25.25 0 010 .5h-2.25a.75.75 0 000 1.5h.086V14.5a.75.75 0 001.5 0v-1.086c.87-.14 1.5-.78 1.5-1.664 0-.966-.784-1.75-1.75-1.75h-1.5a.25.25 0 010-.5h2.25a.75.75 0 000-1.5h-.086V5.75z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'unknown':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M18 10a8 8 0 11-16 0 8 8 0 0116 0zm-8-3a1 1 0 00-.867.5 1 1 0 11-1.731-1A3 3 0 0113 8a3.001 3.001 0 01-2 2.83V11a1 1 0 11-2 0v-1a1 1 0 011-1 1 1 0 100-2zm0 8a1 1 0 100-2 1 1 0 000 2z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'cancelled':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M10 18a8 8 0 100-16 8 8 0 000 16zM8.28 7.22a.75.75 0 00-1.06 1.06L8.94 10l-1.72 1.72a.75.75 0 101.06 1.06L10 11.06l1.72 1.72a.75.75 0 101.06-1.06L11.06 10l1.72-1.72a.75.75 0 00-1.06-1.06L10 8.94 8.28 7.22z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            case 'settled':
                return (
                    <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                        <path
                            fillRule="evenodd"
                            d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                            clipRule="evenodd"
                        />
                    </svg>
                );
            default:
                return <span className="text-xs font-medium leading-none">—</span>;
        }
    })();

    return (
        <span className="inline-flex items-center justify-center gap-1">
            <span
                className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${SETTLEMENT_ICON_STYLES[kind]}`}
                title={title}
                aria-label={title}
            >
                {icon}
            </span>
            {isMock && (
                <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-violet-500 dark:bg-violet-400"
                    title="mock"
                    aria-label="mock"
                />
            )}
        </span>
    );
}

interface BetEntry {
    _id: string;
    createdAt: string;
    botInstanceId?: string;
    tip_id?: string;
    tip?: string;
    stake: number;
    failedCount: number;
    status: 'SUCCESS' | 'FAILED';
    placeStatus?: 'SUCCESS' | 'FAILED';
    balance?: number;
    orderId?: string;
    odds?: number | null;
    settlement?: BetSettlement;
}

interface TipEntry {
    id: string;
    timestamp: string;
    message: string;
    source: string;
}

const BET_PAGE_SIZES = [10, 25, 50] as const;

function PlaceStatusIcon({ status }: { status: 'SUCCESS' | 'FAILED' }) {
    const isSuccess = status === 'SUCCESS';
    const label = isSuccess ? 'Success' : 'Failed';
    return (
        <span
            className={`inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full ${
                isSuccess
                    ? 'bg-emerald-100 text-emerald-600 dark:bg-emerald-900/50 dark:text-emerald-400'
                    : 'bg-red-100 text-red-600 dark:bg-red-900/50 dark:text-red-400'
            }`}
            title={label}
            aria-label={label}
        >
            {isSuccess ? (
                <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                    <path
                        fillRule="evenodd"
                        d="M16.704 4.153a.75.75 0 01.143 1.052l-8 10.5a.75.75 0 01-1.127.075l-4.5-4.5a.75.75 0 011.06-1.06l3.894 3.893 7.48-9.817a.75.75 0 011.05-.143z"
                        clipRule="evenodd"
                    />
                </svg>
            ) : (
                <svg className="h-3.5 w-3.5" viewBox="0 0 20 20" fill="currentColor" aria-hidden>
                    <path
                        fillRule="evenodd"
                        d="M4.293 4.293a1 1 0 011.414 0L10 8.586l4.293-4.293a1 1 0 111.414 1.414L11.414 10l4.293 4.293a1 1 0 01-1.414 1.414L10 11.414l-4.293 4.293a1 1 0 01-1.414-1.414L8.586 10 4.293 5.707a1 1 0 010-1.414z"
                        clipRule="evenodd"
                    />
                </svg>
            )}
        </span>
    );
}

export default function RealTimeMonitor({
    instanceId,
    isInstanceRunning = false,
    publicMode = false,
    shareToken,
    betHistoryApi,
}: RealTimeMonitorProps) {
    const { data: session } = useSession();
    const isAdmin = !publicMode && (session?.user as any)?.role === 'admin';
    const betHistoryEndpoint = betHistoryApi ?? `/api/bet-history/${instanceId}`;
    const [logs, setLogs] = useState<LogEntry[]>([]);
    const [bets, setBets] = useState<BetEntry[]>([]);
    const [betsPage, setBetsPage] = useState(1);
    const [betsLimit, setBetsLimit] = useState(10);
    const [betsTotal, setBetsTotal] = useState(0);
    const [betsTotalPages, setBetsTotalPages] = useState(1);
    const [tips, setTips] = useState<TipEntry[]>([]);
    const [placeStatusFilter, setPlaceStatusFilter] = useState<'ALL' | 'SUCCESS' | 'FAILED'>('SUCCESS');
    const [isConnected, setIsConnected] = useState(false);
    const [currentBalance, setCurrentBalance] = useState(0); // Default simulated balance
    const [settlementLoading, setSettlementLoading] = useState(false);
    const [settlementFeedback, setSettlementFeedback] = useState<string | null>(null);
    const socketRef = useRef<Socket | null>(null);
    const betsPageRef = useRef(betsPage);
    const betsLimitRef = useRef(betsLimit);
    const placeStatusFilterRef = useRef(placeStatusFilter);
    placeStatusFilterRef.current = placeStatusFilter;

    useEffect(() => {
        betsPageRef.current = betsPage;
    }, [betsPage]);

    useEffect(() => {
        betsLimitRef.current = betsLimit;
    }, [betsLimit]);
    // Use client-exposed env var. NEXT_PUBLIC_* vars are inlined into browser bundles.
    // Keep fallback to server-only BOTMANAGER_URL and localhost for safety.
    const SOCKET_URL = process.env.NEXT_PUBLIC_BOTMANAGER_URL || 'http://localhost:4000';

    // Function to fetch the current balance from the server
    const fetchBalance = async (signal?: AbortSignal) => {
        if (publicMode) return;
        try {
            const res = await fetch(`/api/bot-instances/${instanceId}/balance`, { signal });
            if (!res.ok) {
                console.error('Failed to fetch balance', res.status);
                return;
            }
            const data = await res.json();
            if (data && typeof data.balance === 'number') {
                setCurrentBalance(data.balance);
            }
        } catch (e) {
            if ((e as any).name === 'AbortError') return;
            console.error('Failed to fetch balance', e);
        }
    };

    useEffect(() => {
        // Clear any previous logs, bets, and tips when this monitor is opened or when instanceId changes
        setLogs([]);
        setBets([]);
        setBetsPage(1);
        setBetsTotal(0);
        setBetsTotalPages(1);
        setTips([]);

        // socket connection
        socketRef.current = io(SOCKET_URL, {
            query: shareToken ? { shareToken } : { instanceId },
            transports: ['websocket'],
        });

        socketRef.current.on('connect', () => {
            setIsConnected(true);
            console.log('Connected to WebSocket');
            socketRef.current?.send(
                JSON.stringify(shareToken ? { shareToken } : { subscribe: instanceId })
            );
        });

        socketRef.current.on('disconnect', () => {
            setIsConnected(false);
            console.log('Disconnected from WebSocket');
        });

        socketRef.current.on('log', (data: LogEntry) => {
            setLogs((prev) => [data, ...prev].slice(0, 100)); // Keep last 100 logs
        });

        socketRef.current.on('bet', (data: any) => {
            const incomingStatus = data.placeStatus || data.status || (data.result === 'WIN' ? 'SUCCESS' : 'FAILED');
            if (placeStatusFilterRef.current !== 'ALL' && incomingStatus !== placeStatusFilterRef.current) return;
            const mapped: Partial<BetEntry> = {
                _id: data._id || data.id || Math.random().toString(36).substr(2, 9),
                createdAt: data.createdAt || new Date().toISOString(),
                stake: data.stake || data.amount || 0,
                status: data.status || (data.result === 'WIN' ? 'SUCCESS' : 'FAILED'),
                placeStatus: data.placeStatus || data.status,
                failedCount: data.failedCount || 0,
                balance: data.balance,
                orderId: data.orderId,
                odds: data.odds,
                settlement: data.settlement,
            };
            setBets((prev) => {
                if (betsPageRef.current !== 1) return prev;
                const exists = prev.some((b) => b._id === mapped._id);
                if (exists) return prev;
                return [mapped as BetEntry, ...prev].slice(0, betsLimitRef.current);
            });
            if (betsPageRef.current === 1) {
                setBetsTotal((t) => t + 1);
            }
        });

        socketRef.current.on('tip', (data: TipEntry) => {
            setTips((prev) => {
                const withoutSame = prev.filter(t => t.id !== data.id);
                return [data, ...withoutSame].slice(0, 10);
            });
        });

        return () => {
            if (socketRef.current) {
                socketRef.current.disconnect();
            }
        };
    }, [instanceId, shareToken]);

    // Fetch balance initially and every 1 minute
    useEffect(() => {
        if (publicMode) return;
        let mounted = true;
        const controller = new AbortController();

        // initial fetch
        fetchBalance(controller.signal);

        // Poll every 1 minute
        const interval = setInterval(() => fetchBalance(), 60_000);

        return () => {
            mounted = false;
            controller.abort();
            clearInterval(interval);
        };
    }, [instanceId, SOCKET_URL, publicMode]);

    const mapBetRows = (rows: any[]): BetEntry[] =>
        (rows || []).map(
            (b: any) =>
                ({
                    _id: b._id,
                    createdAt: b.createdAt,
                    botInstanceId: b.botInstanceId || b.botInstance || b.botInstanceId,
                    tip_id: b.tip_id,
                    tip: b.tip,
                    stake: b.stake,
                    failedCount: b.failedCount || 0,
                    status: b.status,
                    placeStatus: b.placeStatus ?? b.status,
                    balance: b.balance,
                    orderId: b.orderId,
                    odds: b.odds,
                    settlement: b.settlement,
                }) as BetEntry
        );

    const fetchBetsRef = useRef<(() => Promise<void>) | null>(null);

    // Poll DB for BetHistory for this instance
    useEffect(() => {
        let mounted = true;
        const fetchBets = async () => {
            try {
                const params = new URLSearchParams({
                    page: String(betsPage),
                    limit: String(betsLimit),
                });
                if (placeStatusFilter !== 'ALL') {
                    params.set('placeStatus', placeStatusFilter);
                }
                const res = await fetch(`${betHistoryEndpoint}?${params}`);
                if (!res.ok) return;
                const dataRaw = await res.json();
                if (!mounted) return;
                const rows = dataRaw?.bets ?? [];
                const pagination = dataRaw?.pagination;
                const totalPages = pagination?.totalPages ?? 1;
                if (betsPage > totalPages) {
                    setBetsPage(totalPages);
                    return;
                }
                setBets(mapBetRows(rows));
                if (pagination) {
                    setBetsTotal(pagination.total ?? 0);
                    setBetsTotalPages(totalPages);
                }
            } catch (e) {
                console.error('Failed to fetch bet history', e);
            }
        };

        fetchBetsRef.current = fetchBets;
        fetchBets();
        const poll = setInterval(fetchBets, 3000);

        return () => {
            mounted = false;
            fetchBetsRef.current = null;
            clearInterval(poll);
        };
    }, [instanceId, betHistoryEndpoint, betsPage, betsLimit, placeStatusFilter]);

    const triggerManualSettlement = async () => {
        if (!isInstanceRunning || settlementLoading) return;
        setSettlementLoading(true);
        setSettlementFeedback(null);
        try {
            const res = await fetch(`/api/bot-instances/${instanceId}/settlement`, { method: 'POST' });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                const msg = data?.error || `Settlement failed (${res.status})`;
                setSettlementFeedback(msg);
                console.error('Manual settlement failed', msg);
                return;
            }
            if (data.skipped && data.reason) {
                const reasonLabels: Record<string, string> = {
                    bot_not_loaded: 'Bot not loaded in mainbot',
                    bot_not_running: 'Bot not running',
                    settlement_not_supported: 'Settlement not supported for this bot',
                    cannot_sync: 'Session busy (login or bet in progress)',
                    no_pending: 'No pending bets to settle',
                };
                setSettlementFeedback(reasonLabels[data.reason] || `Skipped: ${data.reason}`);
            } else if (data.error) {
                setSettlementFeedback(data.error);
            } else {
                const updates = data.updates ?? 0;
                const pending = data.pending ?? 0;
                setSettlementFeedback(
                    updates > 0
                        ? `Settled ${updates} of ${pending} pending bet(s)`
                        : pending > 0
                          ? `Checked ${pending} bet(s), none settled yet`
                          : 'No pending bets'
                );
                await fetchBetsRef.current?.();
            }
        } catch (e) {
            const msg = e instanceof Error ? e.message : 'Settlement request failed';
            setSettlementFeedback(msg);
            console.error('Manual settlement error', e);
        } finally {
            setSettlementLoading(false);
        }
    };

    useEffect(() => {
        if (!settlementFeedback) return;
        const t = setTimeout(() => setSettlementFeedback(null), 4000);
        return () => clearTimeout(t);
    }, [settlementFeedback]);

    const goToBetsPage = (p: number) => {
        setBetsPage(Math.min(Math.max(1, p), betsTotalPages));
    };

    const handleBetsLimitChange = (newLimit: number) => {
        setBetsLimit(newLimit);
        setBetsPage(1);
    };

    const removeBet = async (betId: string) => {
        try {
            const res = await fetch(`/api/bet-history/${instanceId}?betId=${encodeURIComponent(betId)}`, { method: 'DELETE' });
            if (!res.ok) return;
            const remainingOnPage = bets.filter((b) => b._id !== betId).length;
            setBetsTotal((t) => Math.max(0, t - 1));
            if (remainingOnPage === 0 && betsPage > 1) {
                setBetsPage((p) => p - 1);
            } else {
                setBets((prev) => prev.filter((b) => b._id !== betId));
            }
        } catch (e) {
            console.error('Failed to remove bet', e);
        }
    };

    const formatBetTime = (iso: string) => {
        const d = new Date(iso);
        if (Number.isNaN(d.getTime())) return '—';
        return d.toLocaleString(undefined, {
            year: 'numeric',
            month: '2-digit',
            day: '2-digit',
            hour: '2-digit',
            minute: '2-digit',
            second: '2-digit',
            hour12: false,
        });
    };

    const truncateOrderId = (id: string | undefined, maxLen = 20) => {
        if (!id) return '—';
        if (id.length <= maxLen) return id;
        return id.slice(0, maxLen - 3) + '…';
    };

    const decodeTipMessage = (s: string) => {
        if (!s) return s;
        let decoded = s;
        try {
            decoded = decodeURIComponent(s);
        } catch (e) {
            decoded = s;
        }
        try {
            return he.decode(decoded);
        } catch (e) {
            return decoded;
        }
    };

    return (
        <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {/* Betting History - full width first row */}
            <div className="rounded-lg bg-white p-6 shadow dark:bg-gray-800 lg:col-span-2">
                <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-3">
                        <h3 className="text-lg font-medium text-gray-900 dark:text-white">Betting History</h3>
                        {/* <div className="inline-flex overflow-hidden rounded-md border border-gray-200 dark:border-gray-600" role="group" aria-label="Place status">
                            {(['ALL', 'SUCCESS', 'FAILED'] as const).map((value, idx) => (
                                <button
                                    key={value}
                                    type="button"
                                    onClick={() => {
                                        setPlaceStatusFilter(value);
                                        setBetsPage(1);
                                    }}
                                    className={`px-2.5 py-1 text-xs font-medium ${
                                        placeStatusFilter === value
                                            ? 'bg-gray-900 text-white dark:bg-gray-100 dark:text-gray-900'
                                            : 'bg-white text-gray-700 hover:bg-gray-50 dark:bg-gray-800 dark:text-gray-200'
                                    } ${idx > 0 ? 'border-l border-gray-200 dark:border-gray-600' : ''}`}
                                >
                                    {value === 'ALL' ? 'All' : value === 'SUCCESS' ? 'Success' : 'Failed'}
                                </button>
                            ))}
                        </div> */}
                        {isAdmin && (
                            <button
                                type="button"
                                onClick={() => triggerManualSettlement()}
                                disabled={!isInstanceRunning || settlementLoading}
                                title={
                                    !isInstanceRunning
                                        ? '인스턴스가 RUNNING일 때만 사용 가능'
                                        : 'Fetch settlement results from the bookmaker'
                                }
                                className="inline-flex items-center gap-1.5 rounded-md border border-blue-200 bg-blue-50 px-2.5 py-1 text-xs font-medium text-blue-700 transition hover:bg-blue-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
                            >
                                {settlementLoading ? (
                                    <>
                                        <span className="h-3 w-3 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                                        Fetching Result…
                                    </>
                                ) : (
                                    'Fetch Result'
                                )}
                            </button>
                        )}
                        {settlementFeedback && (
                            <span className="text-xs text-gray-600 dark:text-gray-400">{settlementFeedback}</span>
                        )}
                    </div>
                    {betsTotal > 0 && (
                        <span className="text-sm text-gray-500 dark:text-gray-400">
                            Showing {(betsPage - 1) * betsLimit + 1}–{Math.min(betsPage * betsLimit, betsTotal)} of {betsTotal}
                        </span>
                    )}
                </div>
                <div className="overflow-x-auto rounded border border-gray-200 dark:border-gray-700">
                    <table className="min-w-full divide-y divide-gray-200 dark:divide-gray-700">
                        <thead className="bg-gray-50 dark:bg-gray-700">
                            <tr>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Time</th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Order ID</th>
                                <th className="w-14 px-2 py-2 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300" title="Bet placement status">
                                    PLACE
                                </th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Odds</th>
                                <th className="w-14 px-2 py-2 text-center text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300" title="Settlement status">
                                    STATUS
                                </th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Profit</th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Tip</th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Stake</th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Balance</th>
                                <th className="px-3 py-2 text-left text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Failures</th>
                                {isAdmin && <th className="px-3 py-2 text-right text-xs font-medium uppercase tracking-wider text-gray-500 dark:text-gray-300">Actions</th>}
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-gray-200 bg-white dark:divide-gray-700 dark:bg-gray-800 text-sm">
                            {bets.map((bet) => {
                                const placeStatus = bet.placeStatus ?? bet.status;
                                const isMock = bet.settlement?.raw?.mock === true;
                                const profit =
                                    bet.settlement?.status === 'SETTLED' && bet.settlement.profit != null
                                        ? Number(bet.settlement.profit)
                                        : null;
                                return (
                                <tr key={bet._id}>
                                    <td className="whitespace-nowrap px-3 py-2 tabular-nums text-gray-500 dark:text-gray-300">{formatBetTime(bet.createdAt)}</td>
                                    <td className="px-3 py-2 max-w-[10rem]" title={bet.orderId || undefined}>
                                        <span className="block truncate font-mono text-xs text-gray-600 dark:text-gray-400">{truncateOrderId(bet.orderId)}</span>
                                    </td>
                                    <td className="w-14 px-2 py-2 text-center">
                                        <PlaceStatusIcon status={placeStatus === 'SUCCESS' ? 'SUCCESS' : 'FAILED'} />
                                    </td>
                                    <td className="px-3 py-2 text-gray-600 dark:text-gray-300">
                                        {bet.odds != null ? Number(bet.odds).toFixed(2) : '—'}
                                    </td>
                                    <td className="w-14 px-2 py-2 text-center">
                                        <SettlementStatusIcon settlement={bet.settlement} isMock={isMock} />
                                    </td>
                                    <td
                                        className={`px-3 py-2 text-sm font-medium tabular-nums ${
                                            profit == null
                                                ? 'text-gray-400'
                                                : profit > 0
                                                  ? 'text-emerald-600 dark:text-emerald-400'
                                                  : profit < 0
                                                    ? 'text-red-600 dark:text-red-400'
                                                    : 'text-gray-600 dark:text-gray-300'
                                        }`}
                                    >
                                        {profit != null ? (profit > 0 ? `+$${profit.toFixed(2)}` : `$${profit.toFixed(2)}`) : '—'}
                                    </td>
                                    <td className="px-3 py-2">
                                        <div className="text-sm text-gray-700 dark:text-gray-200 truncate max-w-sm">{decodeTipMessage(bet.tip || bet.tip_id || '')}</div>
                                    </td>
                                    <td className={`px-3 py-2 font-medium text-gray-700 dark:text-gray-200`}>{bet.stake}</td>
                                    <td className="px-3 py-2 font-medium text-gray-700 dark:text-gray-200">{bet.balance != null ? `$${Number(bet.balance).toFixed(2)}` : '—'}</td>
                                    <td className={`px-3 py-2 font-medium ${bet.failedCount > 0 ? 'text-red-600 dark:text-red-400' : 'text-gray-600 dark:text-gray-300'}`}>{bet.failedCount}</td>
                                    {isAdmin && (
                                        <td className="px-3 py-2 text-right">
                                            <button
                                                onClick={() => removeBet(bet._id)}
                                                aria-label="Remove bet"
                                                className="inline-flex items-center rounded p-1 text-gray-400 hover:bg-red-100 hover:text-red-600 dark:hover:bg-red-900/30 dark:hover:text-red-400"
                                                title="Remove bet"
                                            >
                                                <svg xmlns="http://www.w3.org/2000/svg" className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor" strokeWidth={2}>
                                                    <path strokeLinecap="round" strokeLinejoin="round" d="M19 7l-.867 12.142A2 2 0 0116.138 21H7.862a2 2 0 01-1.995-1.858L5 7m5 4v6m4-6v6m1-10V4a1 1 0 00-1-1h-4a1 1 0 00-1 1v3M4 7h16" />
                                                </svg>
                                            </button>
                                        </td>
                                    )}
                                </tr>
                            );
                            })}
                            {bets.length === 0 && (
                                <tr><td colSpan={isAdmin ? 11 : 10} className="px-3 py-4 text-center text-gray-500">No bets yet</td></tr>
                            )}
                        </tbody>
                    </table>
                </div>
                {(betsTotal > 0 || betsTotalPages > 1) && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-4 rounded-lg border border-gray-200 bg-gray-50/80 px-4 py-3 dark:border-gray-700 dark:bg-gray-900/40">
                        <select
                            value={betsLimit}
                            onChange={(e) => handleBetsLimitChange(Number(e.target.value))}
                            className="rounded-lg border border-gray-300 px-2.5 py-1.5 text-sm focus:border-blue-500 focus:outline-none focus:ring-1 focus:ring-blue-500 dark:border-gray-600 dark:bg-gray-700 dark:text-white"
                            aria-label="Bets per page"
                        >
                            {BET_PAGE_SIZES.map((s) => (
                                <option key={s} value={s}>
                                    {s} per page
                                </option>
                            ))}
                        </select>
                        {betsTotalPages > 1 && (
                            <div className="flex items-center gap-1">
                                <button
                                    type="button"
                                    onClick={() => goToBetsPage(1)}
                                    disabled={betsPage <= 1}
                                    className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40 disabled:hover:bg-transparent dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                                    aria-label="First page"
                                >
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M11 19l-7-7 7-7m8 14l-7-7 7-7" />
                                    </svg>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => goToBetsPage(betsPage - 1)}
                                    disabled={betsPage <= 1}
                                    className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40 disabled:hover:bg-transparent dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                                    aria-label="Previous page"
                                >
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" />
                                    </svg>
                                </button>
                                <span className="min-w-[80px] px-3 py-1 text-center text-sm text-gray-600 dark:text-gray-400">
                                    {betsPage} / {betsTotalPages}
                                </span>
                                <button
                                    type="button"
                                    onClick={() => goToBetsPage(betsPage + 1)}
                                    disabled={betsPage >= betsTotalPages}
                                    className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40 disabled:hover:bg-transparent dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                                    aria-label="Next page"
                                >
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 5l7 7-7 7" />
                                    </svg>
                                </button>
                                <button
                                    type="button"
                                    onClick={() => goToBetsPage(betsTotalPages)}
                                    disabled={betsPage >= betsTotalPages}
                                    className="rounded-lg p-2 text-gray-500 transition hover:bg-gray-100 hover:text-gray-700 disabled:opacity-40 disabled:hover:bg-transparent dark:text-gray-400 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                                    aria-label="Last page"
                                >
                                    <svg className="h-4 w-4" fill="none" viewBox="0 0 24 24" stroke="currentColor">
                                        <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M13 5l7 7-7 7M5 5l7 7-7 7" />
                                    </svg>
                                </button>
                            </div>
                        )}
                    </div>
                )}
            </div>

            {/* System Logs - same row as Latest Tips */}
            <div className="rounded-lg bg-white p-6 shadow dark:bg-gray-800">
                <div className="mb-4 flex flex-col justify-between gap-2 sm:flex-row sm:items-center">
                    <h3 className="text-lg font-medium text-gray-900 dark:text-white">System Logs</h3>
                    <div className="flex items-center gap-3">
                        {!publicMode && (
                            <>
                                <div className="text-sm font-medium text-gray-600 dark:text-gray-300">
                                    Live Balance: <span className="text-lg font-bold text-gray-900 dark:text-white">${currentBalance.toFixed(2)}</span>
                                </div>
                                <button
                                    onClick={() => fetchBalance()}
                                    aria-label="Refresh balance"
                                    className="inline-flex items-center rounded-md border border-gray-200 bg-white px-2 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-700 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                                >
                                    Refresh
                                </button>
                            </>
                        )}
                        <span className={`inline-flex h-2 w-2 rounded-full ${isConnected ? 'bg-green-500' : 'bg-yellow-500'}`} title={isConnected ? 'Connected' : 'Simulating/Connecting'} />
                    </div>
                </div>
                <div className="h-64 overflow-y-auto rounded bg-gray-50 p-4 font-mono text-xs text-gray-700 sm:h-80 dark:bg-gray-900 dark:text-gray-300">
                    {logs.map((log, i) => (
                        <div key={i} className="mb-1">
                            <span className="text-gray-500">[{log.timestamp}]</span>{' '}
                            <span className={log.level === 'ERROR' ? 'text-red-400' : log.level === 'WARN' ? 'text-yellow-400' : 'text-blue-400'}>
                                {log.level}
                            </span>:{' '}
                            {log.message}
                        </div>
                    ))}
                    {logs.length === 0 && <div className="text-gray-600">No logs received yet...</div>}
                </div>
            </div>

            {/* Latest Tips - same row as System Logs */}
            <div className="rounded-lg bg-white p-6 shadow dark:bg-gray-800">
                <h3 className="mb-4 text-lg font-medium text-gray-900 dark:text-white">Latest Tips</h3>
                <div className="space-y-3">
                    {tips.map((tip) => (
                        <div key={tip.id} className="border-l-4 border-blue-500 bg-blue-50 p-3 dark:bg-blue-900/20 dark:border-blue-400">
                            <div className="flex justify-between">
                                <span className="text-xs font-bold text-blue-700 dark:text-blue-300">{tip.source}</span>
                                <span className="text-xs text-gray-500 dark:text-gray-400">{tip.timestamp.split('T')[1]?.split('.')[0]}</span>
                            </div>
                            <p className="mt-1 text-sm text-gray-700 dark:text-gray-200">{decodeTipMessage(tip.message)}</p>
                        </div>
                    ))}
                    {tips.length === 0 && <div className="text-center text-gray-500 py-4">No tips received</div>}
                </div>
            </div>
        </div>
    );
}
