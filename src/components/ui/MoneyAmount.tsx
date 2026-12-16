import { formatMoney, formatSignedMoney } from '@/lib/money';
import { cn } from '@/lib/cn';

interface Props {
  amount: number;
  currency?: string;
  signed?: boolean;
  tone?: 'auto' | 'neutral' | 'positive' | 'negative';
  className?: string;
}

/** Affichage unique des montants : chiffres tabulaires, couleur selon le sens. */
export function MoneyAmount({ amount, currency = 'XOF', signed = false, tone = 'neutral', className }: Props) {
  const resolved = tone === 'auto' ? (amount > 0 ? 'positive' : amount < 0 ? 'negative' : 'neutral') : tone;
  return (
    <span className={cn('tabular whitespace-nowrap font-semibold',
      resolved === 'positive' && 'text-positive', resolved === 'negative' && 'text-negative', className)}>
      {signed ? formatSignedMoney(amount, currency) : formatMoney(amount, currency)}
    </span>
  );
}
