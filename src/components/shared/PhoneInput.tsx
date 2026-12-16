import { Input } from '@/components/ui';

export function PhoneInput({ value, onChange, id, invalid, describedBy, disabled }: {
  value: string; onChange: (v: string) => void; id?: string; invalid?: boolean; describedBy?: string | undefined; disabled?: boolean;
}) {
  return (
    <div className="flex">
      <span className="inline-flex h-12 shrink-0 items-center whitespace-nowrap rounded-l-xl border border-r-0 border-line bg-canvas px-3 text-base font-medium text-muted" aria-hidden>
        🇨🇮 +225
      </span>
      <Input
        id={id}
        type="tel"
        inputMode="tel"
        autoComplete="tel-national"
        placeholder="07 01 02 03 04"
        value={value}
        disabled={disabled}
        invalid={invalid}
        aria-describedby={describedBy}
        onChange={(e) => onChange(e.target.value.replace(/[^\d\s+]/g, '').slice(0, 17))}
        className="rounded-l-none tabular"
      />
    </div>
  );
}
