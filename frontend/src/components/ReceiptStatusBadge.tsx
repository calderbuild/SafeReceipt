import { useT } from '../lib/i18n';
import type { MessageKey } from '../lib/messages';

const outcomes = new Map<string, { label: MessageKey; color: string }>([
  ['VERIFIED', { label: 'receipts.status.verified', color: 'bg-emerald-500/20 text-emerald-400' }],
  ['MISMATCH', { label: 'receipts.status.mismatch', color: 'bg-red-500/20 text-red-400' }],
  ['EXECUTED', { label: 'receipts.status.executed', color: 'bg-blue-500/20 text-blue-400' }],
]);
const created = { label: 'receipts.status.created', color: 'bg-slate-500/20 text-slate-400' } as const;

/** V1 lists show outcomes only. Detail pages treat missing and unknown statuses as CREATED. */
export function ReceiptStatusBadge({ status, view }: { status?: string; view: 'list' | 'detail' }) {
  const t = useT();
  const badge = outcomes.get(status ?? '') ?? (view === 'detail' ? created : undefined);
  if (!badge) return null;
  const size = view === 'detail' ? 'px-3 py-1 rounded-lg text-sm' : 'px-2 py-0.5 rounded text-xs';
  return <span className={`${size} font-medium ${badge.color}`}>{t(badge.label)}</span>;
}
