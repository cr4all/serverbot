'use client';

import { useCallback, useEffect, useState } from 'react';
import InstancePerformance from '@/components/InstancePerformance';
import InstanceStatsStrip from '@/components/InstanceStatsStrip';
import RealTimeMonitor from '@/components/RealTimeMonitor';
import CreateBotDialog from '@/app/dashboard/CreateBotDialog';
import { IBotInstance } from '@/types';

interface PublicInstanceInfo {
    id?: string;
    name: string;
    status: string;
    createdAt?: string | null;
    lastHeartbeat?: string | null;
    lastBalance?: number;
    config?: Record<string, unknown>;
    botId?: {
        _id?: string;
        name?: string;
        type?: string;
        subtype?: number;
        configParams?: unknown[];
        defaultConfig?: Record<string, unknown>;
        botTier?: string;
        templateStatus?: string;
    } | null;
    botTemplateName?: string;
    share?: { createdAt?: string | null; expiresAt?: string | null };
    canControl?: boolean;
}

function statusClass(status: string): string {
    if (status === 'RUNNING') {
        return 'bg-emerald-50 text-emerald-700 dark:bg-emerald-950/50 dark:text-emerald-300';
    }
    if (status === 'STARTING' || status === 'STOPPING') {
        return 'bg-amber-50 text-amber-700 dark:bg-amber-950/40 dark:text-amber-300';
    }
    if (status === 'ERROR') {
        return 'bg-red-50 text-red-700 dark:bg-red-950/40 dark:text-red-300';
    }
    return 'bg-gray-100 text-gray-600 dark:bg-gray-700/80 dark:text-gray-300';
}

export default function PublicInstanceView({ token }: { token: string }) {
    const [info, setInfo] = useState<PublicInstanceInfo | null>(null);
    const [loading, setLoading] = useState(true);
    const [error, setError] = useState<string | null>(null);
    const [editOpen, setEditOpen] = useState(false);
    const [actionLoading, setActionLoading] = useState(false);
    const [actionError, setActionError] = useState<string | null>(null);

    const load = useCallback(async () => {
        try {
            const res = await fetch(`/api/share/${encodeURIComponent(token)}`, {
                cache: 'no-store',
            });
            if (!res.ok) {
                const body = await res.json().catch(() => ({}));
                setError(body?.error || `Share link unavailable (${res.status})`);
                setInfo(null);
                return;
            }
            const data = (await res.json()) as PublicInstanceInfo;
            setInfo(data);
            setError(null);
        } catch {
            setError('Failed to load shared instance');
        } finally {
            setLoading(false);
        }
    }, [token]);

    useEffect(() => {
        load();
        const interval = setInterval(load, 15_000);
        return () => clearInterval(interval);
    }, [load]);

    const patchInstance = useCallback(
        async (body: Record<string, unknown>) => {
            const res = await fetch(`/api/share/${encodeURIComponent(token)}`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify(body),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) {
                throw new Error(data?.error || `Request failed (${res.status})`);
            }
            return data as PublicInstanceInfo;
        },
        [token],
    );

    const toggleStatus = async () => {
        if (!info || !info.canControl) return;
        const nextStatus = info.status === 'RUNNING' ? 'STOPPED' : 'RUNNING';
        setActionError(null);
        setActionLoading(true);
        try {
            const updated = await patchInstance({ status: nextStatus });
            setInfo(updated);
        } catch (e) {
            setActionError(e instanceof Error ? e.message : 'Failed to update instance');
        } finally {
            setActionLoading(false);
        }
    };

    const editInitialData = info
        ? ({
              _id: info.id ?? token,
              botId: (info.botId ?? {}) as IBotInstance['botId'],
              name: info.name,
              lastBalance: info.lastBalance ?? 0,
              config: info.config ?? {},
              status: info.status,
          } as unknown as IBotInstance)
        : null;

    if (loading) {
        return (
            <div className="flex min-h-[60vh] items-center justify-center">
                <div className="flex flex-col items-center gap-3">
                    <div className="h-8 w-8 animate-spin rounded-full border-2 border-blue-600 border-t-transparent" />
                    <p className="text-sm text-gray-500 dark:text-gray-400">Loading shared instance…</p>
                </div>
            </div>
        );
    }

    if (!info) {
        return (
            <div className="mx-auto flex min-h-[60vh] max-w-lg flex-col items-center justify-center gap-3 px-4 text-center">
                <h1 className="text-xl font-semibold text-gray-900 dark:text-white">
                    This share link is unavailable
                </h1>
                <p className="text-sm text-gray-500 dark:text-gray-400">
                    {error || 'The owner may have disabled sharing or the link expired.'}
                </p>
            </div>
        );
    }

    const isRunning = info.status === 'RUNNING';
    const statsBase = `/api/share/${encodeURIComponent(token)}/stats`;

    return (
        <div className="mx-auto max-w-7xl space-y-6 px-4 py-8 sm:px-6 lg:px-8">
            <section className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-sm dark:border-gray-700/80 dark:bg-gray-800/90">
                <div className="border-b border-gray-100 px-5 py-5 sm:px-6 dark:border-gray-700/80">
                    <div className="flex flex-wrap items-center gap-3">
                        <span
                            className={`h-2.5 w-2.5 shrink-0 rounded-full ring-4 ${
                                isRunning ? 'bg-emerald-500 ring-emerald-500/20' : 'bg-red-500 ring-red-500/20'
                            }`}
                            aria-hidden
                        />
                        <h1 className="truncate text-2xl font-semibold tracking-tight text-gray-900 dark:text-white sm:text-3xl">
                            {info.name}
                        </h1>
                        <span
                            className={`inline-flex shrink-0 items-center rounded-full px-2.5 py-0.5 text-xs font-semibold uppercase tracking-wide ${statusClass(info.status)}`}
                        >
                            {info.status}
                        </span>
                        {info.canControl ? (
                            <>
                                <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
                                    Shared control
                                </span>
                                <button
                                    type="button"
                                    onClick={toggleStatus}
                                    disabled={actionLoading || info.status === 'STARTING' || info.status === 'STOPPING'}
                                    className={`rounded-md px-3 py-1 text-xs font-medium text-white disabled:cursor-not-allowed disabled:opacity-60 ${
                                        isRunning ? 'bg-red-600 hover:bg-red-700' : 'bg-emerald-600 hover:bg-emerald-700'
                                    }`}
                                >
                                    {actionLoading ? 'Working…' : isRunning ? 'Stop' : 'Start'}
                                </button>
                                <button
                                    type="button"
                                    onClick={() => setEditOpen(true)}
                                    className="rounded-md border border-gray-300 bg-white px-3 py-1 text-xs font-medium text-gray-700 hover:bg-gray-50 dark:border-gray-600 dark:bg-gray-800 dark:text-gray-200 dark:hover:bg-gray-700"
                                >
                                    Edit
                                </button>
                            </>
                        ) : (
                            <span className="inline-flex shrink-0 items-center rounded-full border border-blue-200 bg-blue-50 px-2.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-300">
                                Shared read-only
                            </span>
                        )}
                    </div>
                    {actionError && (
                        <p className="mt-2 text-xs text-red-600 dark:text-red-400">{actionError}</p>
                    )}
                    <div className="mt-3 flex flex-wrap gap-2 text-xs text-gray-600 dark:text-gray-300">
                        {info.botTemplateName && (
                            <span className="inline-flex items-center rounded-lg bg-gray-50 px-2.5 py-1 dark:bg-gray-900/50">
                                <span className="text-gray-400 dark:text-gray-500">Template · </span>
                                <span className="ml-0.5 font-medium">{info.botTemplateName}</span>
                            </span>
                        )}
                        {info.share?.expiresAt && (
                            <span className="inline-flex items-center rounded-lg bg-gray-50 px-2.5 py-1 dark:bg-gray-900/50">
                                <span className="text-gray-400 dark:text-gray-500">Expires · </span>
                                <span className="ml-0.5 font-medium">
                                    {new Date(info.share.expiresAt).toLocaleDateString()}
                                </span>
                            </span>
                        )}
                    </div>
                </div>
                <div className="px-5 py-4 sm:px-6">
                    <p className="mb-2 text-[10px] font-medium uppercase tracking-wider text-gray-400 dark:text-gray-500">
                        Last month snapshot
                    </p>
                    <InstanceStatsStrip
                        botInstanceId={token}
                        statsUrl={`${statsBase}?period=month&offset=-1`}
                    />
                </div>
            </section>

            <div className="overflow-hidden rounded-2xl border border-gray-200/90 bg-white shadow-sm dark:border-gray-700/80 dark:bg-gray-800/90">
                <div className="p-5 sm:p-6">
                    <InstancePerformance
                        instanceId={token}
                        embedded
                        statsBasePath={statsBase}
                    />
                </div>
            </div>

            <RealTimeMonitor
                instanceId={token}
                isInstanceRunning={isRunning}
                publicMode
                shareToken={token}
                betHistoryApi={`/api/share/${encodeURIComponent(token)}/bet-history`}
            />

            <CreateBotDialog
                isOpen={editOpen}
                onClose={() => setEditOpen(false)}
                onSuccess={() => {
                    setEditOpen(false);
                    load();
                }}
                initialData={editInitialData}
                shareToken={token}
            />

            <p className="pb-4 text-center text-[11px] text-gray-400 dark:text-gray-500">
                {info.canControl
                    ? 'Shared by the instance owner. Anyone with this link can view, edit, and start or stop the instance.'
                    : 'Public read-only view. Live logs and bet history are shared by the instance owner.'}
            </p>
        </div>
    );
}
