import { forwardRef } from 'react';
import { Input } from '@/components/ui';
import { formatAmountTyping } from '@/lib/money';

interface Props {
  value: string;
  onChange: (value: string) => void;
  onBlur?: () => void;
  currency?: string;
  id?: string;
  invalid?: boolean;
  describedBy?: string | undefined;
  disabled?: boolean;
  placeholder?: string;
}

/** Saisie en chiffres entiers ; les espaces de milliers s'ajoutent pendant la frappe. */
export const AmountInput = forwardRef<HTMLInputElement, Props>(function AmountInput(
  { value, onChange, onBlur, currency = 'XOF', id, invalid, describedBy, disabled, placeholder = '0' }, ref,
) {
  return (
    <div className="relative">
      <Input
        ref={ref}
        id={id}
        inputMode="numeric"
        autoComplete="off"
        placeholder={placeholder}
        value={value}
        disabled={disabled}
        invalid={invalid}
        aria-describedby={describedBy}
        onChange={(e) => onChange(formatAmountTyping(e.target.value))}
        onBlur={onBlur}
        className="tabular pr-16 text-lg font-semibold"
      />
      <span className="pointer-events-none absolute inset-y-0 right-3.5 flex items-center text-sm font-medium text-muted">
        {currency === 'XOF' || currency === 'XAF' ? 'FCFA' : currency}
      </span>
    </div>
  );
});
