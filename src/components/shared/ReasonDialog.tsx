import { useState } from 'react';
import { Button, ErrorAlert, Field, Modal, Textarea } from '@/components/ui';

interface Props {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description: string;
  confirmLabel: string;
  danger?: boolean;
  onConfirm: (reason: string) => Promise<unknown>;
}

/** Confirmation avec motif obligatoire (annulation, contrepassation, refus). */
export function ReasonDialog({ open, onOpenChange, title, description, confirmLabel, danger = true, onConfirm }: Props) {
  const [reason, setReason] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const tooShort = reason.trim().length < 3;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (tooShort) return;
    setBusy(true); setError(null);
    try {
      await onConfirm(reason.trim());
      setReason('');
      onOpenChange(false);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={title} description={description}>
      <form onSubmit={submit} className="space-y-4">
        <Field label="Motif" hint="Visible dans l’historique.">
          {(id, d) => <Textarea id={id} aria-describedby={d} value={reason} onChange={(e) => setReason(e.target.value)} maxLength={300} required />}
        </Field>
        <ErrorAlert error={error} />
        <div className="flex justify-end gap-2">
          <Button variant="secondary" onClick={() => onOpenChange(false)}>Retour</Button>
          <Button type="submit" variant={danger ? 'danger' : 'primary'} loading={busy} disabled={tooShort}>{confirmLabel}</Button>
        </div>
      </form>
    </Modal>
  );
}
