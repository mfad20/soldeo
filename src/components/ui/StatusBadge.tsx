import { cn } from '@/lib/cn';

type Tone = 'neutral' | 'positive' | 'negative' | 'warning' | 'info';
const tones: Record<Tone, string> = {
  neutral: 'bg-canvas text-muted border border-line',
  positive: 'bg-positive-bg text-positive',
  negative: 'bg-negative-bg text-negative',
  warning: 'bg-warning-bg text-warning',
  info: 'bg-info-bg text-info',
};

export function StatusBadge({ tone = 'neutral', children, className }: { tone?: Tone; children: React.ReactNode; className?: string }) {
  return <span className={cn('inline-flex items-center rounded-full px-2.5 py-0.5 text-xs font-semibold', tones[tone], className)}>{children}</span>;
}

const DEBT_STATUS: Record<string, { label: string; tone: Tone }> = {
  ongoing: { label: 'En cours', tone: 'info' },
  overdue: { label: 'En retard', tone: 'negative' },
  repaid: { label: 'Remboursée', tone: 'positive' },
  cancelled: { label: 'Annulée', tone: 'neutral' },
};

export function DebtStatusBadge({ status }: { status: string }) {
  const s = DEBT_STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
}

const SETTLEMENT_STATUS: Record<string, { label: string; tone: Tone }> = {
  pending_confirmation: { label: 'À confirmer', tone: 'warning' },
  confirmed: { label: 'Confirmé', tone: 'positive' },
  rejected: { label: 'Refusé', tone: 'negative' },
  cancelled: { label: 'Annulé', tone: 'neutral' },
};

export function SettlementStatusBadge({ status }: { status: string }) {
  const s = SETTLEMENT_STATUS[status] ?? { label: status, tone: 'neutral' as Tone };
  return <StatusBadge tone={s.tone}>{s.label}</StatusBadge>;
}
