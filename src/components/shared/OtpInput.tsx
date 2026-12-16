import { Input } from '@/components/ui';

/** Code à 6 chiffres ; autocomplete one-time-code pour le remplissage automatique sur mobile. */
export function OtpInput({ value, onChange, id, invalid, describedBy, disabled }: {
  value: string; onChange: (v: string) => void; id?: string; invalid?: boolean; describedBy?: string | undefined; disabled?: boolean;
}) {
  return (
    <Input
      id={id}
      inputMode="numeric"
      autoComplete="one-time-code"
      pattern="[0-9]*"
      maxLength={6}
      value={value}
      disabled={disabled}
      invalid={invalid}
      aria-describedby={describedBy}
      onChange={(e) => onChange(e.target.value.replace(/\D/g, '').slice(0, 6))}
      className="tabular text-center text-2xl font-semibold tracking-[0.5em]"
      placeholder="••••••"
    />
  );
}
