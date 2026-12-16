'use client';

import { useCallback, useEffect, useState } from 'react';

interface ShareState {
    enabled: boolean;
    createdAt?: string | null;
    expiresAt?: string | null;
    canControl?: boolean;
}

export default function ShareInstanceButton({ instanceId }: { instanceId: string }) {
    const [open, setOpen] = useState(false);
    const [state, setState] = useState<ShareState | null>(null);
    const [url, setUrl] = useState('');
    const [expiresInDays, setExpiresInDays] = useState('');
    const [canControl, setCanControl] = useState(false);
    const [loading, setLoading] = useState(false);
    const [error, setError] = useState<string | null>(null);
    const [copied, setCopied] = useState(false);

    const loadState = useCallback(async () => {
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/bot-instances/${instanceId}/share`, { cache: 'no-store' });
            if (!res.ok) throw new Error('Failed to load share settings');
            const data = (await res.json()) as ShareState;
            setState(data);
            setCanControl(data.canControl === true);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to load share settings');
        } finally {
            setLoading(false);
        }
    }, [instanceId]);

    useEffect(() => {
        if (open) {
            setCopied(false);
            setUrl('');
            setExpiresInDays('');
            setCanControl(false);
            loadState();
        }
    }, [open, loadState]);

    const createLink = async () => {
        setLoading(true);
        setError(null);
        setCopied(false);
        try {
            const res = await fetch(`/api/bot-instances/${instanceId}/share`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    ...(expiresInDays ? { expiresInDays: Number(expiresInDays) } : {}),
                    canControl,
                }),
            });
            const data = await res.json().catch(() => ({}));
            if (!res.ok) throw new Error(data?.error || 'Failed to create share link');
            setState({
                enabled: true,
                createdAt: data.createdAt ?? null,
                expiresAt: data.expiresAt ?? null,
                canControl: data.canControl === true,
            });
            setUrl(`${window.location.origin}${data.path}`);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to create share link');
        } finally {
            setLoading(false);
        }
    };

    const updateControl = async (next: boolean) => {
        setCanControl(next);
        setError(null);
        if (!state?.enabled) return;
        setLoading(true);
        try {
            const res = await fetch(`/api/bot-instances/${instanceId}/share`, {
                method: 'PATCH',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({ canControl: next }),
            });
            if (!res.ok) {
                const data = await res.json().catch(() => ({}));
                throw new Error(data?.error || 'Failed to update share permission');
            }
            setState((prev) => (prev ? { ...prev, canControl: next } : prev));
        } catch (e) {
            setCanControl(!next);
            setError(e instanceof Error ? e.message : 'Failed to update share permission');
        } finally {
            setLoading(false);
        }
    };

    const revoke = async () => {
        if (!confirm('Disable the public share link? Anyone using it will lose access.')) return;
        setLoading(true);
        setError(null);
        try {
            const res = await fetch(`/api/bot-instances/${instanceId}/share`, { method: 'DELETE' });
            if (!res.ok) throw new Error('Failed to revoke share link');
            setState({ enabled: false, canControl: false });
            setCanControl(false);
            setUrl('');
            setCopied(false);
        } catch (e) {
            setError(e instanceof Error ? e.message : 'Failed to revoke share link');
        } finally {
            setLoading(false);
        }
    };

    const copy = async () => {
        if (!url) return;
        try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 1500);
        } catch {
            setError('Could not copy. Select the link manually.');
        }
    };

    return (
        <>
            <button
                type="button"
                onClick={() => setOpen(true)}
                className="rounded-md border border-blue-200 bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700 hover:bg-blue-100 dark:border-blue-800 dark:bg-blue-950/40 dark:text-blue-300 dark:hover:bg-blue-900/50"
            >
                Share
            </button>

            {open && (
                <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 px-4">
                    <div className="w-full max-w-lg rounded-2xl border border-gray-200 bg-white p-5 shadow-xl dark:border-gray-700 dark:bg-gray-800">
                        <div className="flex items-start justify-between gap-4">
                            <div>
                                <h2 className="text-lg font-semibold text-gray-900 dark:text-white">
                                    Share this instance
                                </h2>
                                <p className="mt-1 text-xs text-gray-500 dark:text-gray-400">
                                    Anyone with the link can view stats, bet history, and live logs. No login
                                    required.
                                    {canControl
                                        ? ' They can also edit the configuration and start/stop the instance.'
                                        : ' The link is read-only.'}
                                </p>
                            </div>
                            <button
                                type="button"
                                onClick={() => setOpen(false)}
                                className="rounded p-1 text-gray-400 hover:bg-gray-100 hover:text-gray-600 dark:hover:bg-gray-700 dark:hover:text-gray-200"
                                aria-label="Close"
                            >
                                ×
                            </button>
                        </div>

                        <div className="mt-4 space-y-3">
                            {state?.enabled && (
                                <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-xs text-emerald-800 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200">
                                    Public sharing is active
                                    {state.expiresAt ? ` · expires ${new Date(state.expiresAt).toLocaleDateString()}` : ''}.
                                    Existing links are not shown again for security; generate a new link to copy one.
                                </div>
                            )}

                            <label className="flex items-start gap-2 rounded-lg border border-gray-200 px-3 py-2 dark:border-gray-700">
                                <input
                                    type="checkbox"
                                    checked={canControl}
                                    onChange={(e) => updateControl(e.target.checked)}
                                    disabled={loading}
                                    className="mt-0.5 rounded border-gray-300 text-blue-600 focus:ring-blue-500"
                                />
                                <span className="text-xs text-gray-700 dark:text-gray-200">
                                    <span className="font-medium">Allow editing and start/stop</span>
                                    <span className="mt-0.5 block text-gray-500 dark:text-gray-400">
                                        {state?.enabled
                                            ? 'Applies to the current link immediately. When off, the link is read-only.'
                                            : 'Applies to the link you create next. When off, the link is read-only.'}
                                    </span>
                                </span>
                            </label>

                            {url && (
                                <div className="flex gap-2">
                                    <input
                                        readOnly
                                        value={url}
                                        onFocus={(e) => e.currentTarget.select()}
                                        className="min-w-0 flex-1 rounded-lg border border-gray-300 bg-gray-50 px-3 py-2 font-mono text-xs text-gray-700 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200"
                                    />
                                    <button
                                        type="button"
                                        onClick={copy}
                                        className="shrink-0 rounded-lg bg-blue-600 px-3 py-2 text-xs font-medium text-white hover:bg-blue-700"
                                    >
                                        {copied ? 'Copied' : 'Copy'}
                                    </button>
                                </div>
                            )}

                            {error && <p className="text-xs text-red-600 dark:text-red-400">{error}</p>}

                            <div className="flex flex-wrap items-center gap-2">
                                <label
                                    htmlFor="share-expiry"
                                    className="text-xs font-medium text-gray-700 dark:text-gray-200"
                                >
                                    New link expiry
                                </label>
                                <select
                                    id="share-expiry"
                                    value={expiresInDays}
                                    onChange={(e) => setExpiresInDays(e.target.value)}
                                    disabled={loading}
                                    className="rounded-lg border border-gray-300 bg-white px-2 py-1.5 text-xs text-gray-700 disabled:opacity-50 dark:border-gray-600 dark:bg-gray-900 dark:text-gray-200"
                                >
                                    <option value="">No expiry</option>
                                    <option value="7">7 days</option>
                                    <option value="30">30 days</option>
                                    <option value="90">90 days</option>
                                </select>
                                <span className="text-xs text-gray-500 dark:text-gray-400">
                                    Applies to the link you generate now.
                                </span>
                            </div>

                            <div className="flex flex-wrap gap-2">
                                <button
                                    type="button"
                                    onClick={createLink}
                                    disabled={loading}
                                    className="rounded-lg bg-gray-900 px-3 py-2 text-xs font-medium text-white hover:bg-gray-800 disabled:opacity-50 dark:bg-gray-100 dark:text-gray-900 dark:hover:bg-white"
                                >
                                    {state?.enabled ? 'Generate new link' : 'Create public link'}
                                </button>
                                {state?.enabled && (
                                    <button
                                        type="button"
                                        onClick={revoke}
                                        disabled={loading}
                                        className="rounded-lg border border-red-200 bg-red-50 px-3 py-2 text-xs font-medium text-red-700 hover:bg-red-100 disabled:opacity-50 dark:border-red-900/60 dark:bg-red-950/30 dark:text-red-300"
                                    >
                                        Disable sharing
                                    </button>
                                )}
                                <button
                                    type="button"
                                    onClick={() => setOpen(false)}
                                    disabled={loading}
                                    className="rounded-lg border border-gray-200 px-3 py-2 text-xs font-medium text-gray-700 hover:bg-gray-50 disabled:opacity-50 dark:border-gray-600 dark:text-gray-200 dark:hover:bg-gray-700"
                                >
                                    Close
                                </button>
                                {loading && (
                                    <span className="self-center text-xs text-gray-500 dark:text-gray-400">
                                        Working…
                                    </span>
                                )}
                            </div>
                        </div>
                    </div>
                </div>
            )}
        </>
    );
}
