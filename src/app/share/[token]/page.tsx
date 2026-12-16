import type { Metadata } from 'next';
import PublicInstanceView from './PublicInstanceView';

export const metadata: Metadata = {
    title: 'Shared instance · ServerBot',
    robots: { index: false, follow: false, nocache: true },
    referrer: 'no-referrer',
};

export default async function SharePage({
    params,
}: {
    params: Promise<{ token: string }>;
}) {
    const { token } = await params;
    return <PublicInstanceView token={token} />;
}
