import { useState } from 'react';
import { Link } from 'react-router';
import { Download, Lock } from 'lucide-react';
import { Button, ErrorAlert } from '@/components/ui';
import { downloadCsv } from '@/services/exports/csv';
import { downloadPdf } from '@/services/exports/pdf';
import { formatMoney } from '@/lib/money';
import { formatDate, todayIso } from '@/lib/dates';
import { exportDebts } from '../api';

const STATUS: Record<string, string> = { ongoing: 'En cours', overdue: 'En retard', repaid: 'Remboursée', cancelled: 'Annulée' };

/** Exports PDF et CSV ; réservés au Premium, vérifié par le serveur (export_debts). */
export function DebtExportButtons({ premium }: { premium: boolean }) {
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState<'csv' | 'pdf' | null>(null);
  if (!premium) {
    return (
      <Link to="/app/premium" className="inline-flex h-9 items-center gap-2 rounded-xl border border-line px-3 text-sm font-semibold text-muted hover:bg-canvas">
        <Lock className="size-4" aria-hidden /> Exporter (Premium)
      </Link>
    );
  }
  async function run(kind: 'csv' | 'pdf') {
    setBusy(kind); setError(null);
    try {
      const rows = await exportDebts();
      const headers = ['Date', 'Sens', 'Contact', 'Motif', 'Montant', 'Remboursé', 'Restant', 'Devise', 'Échéance', 'Statut'];
      if (kind === 'csv') {
        downloadCsv(`soldeo-dettes-${todayIso()}.csv`, headers,
          rows.map((r) => [r.date, r.sens, r.contact, r.motif ?? '', r.montant, r.rembourse, r.restant, r.devise, r.echeance ?? '', STATUS[r.statut] ?? r.statut]));
      } else {
        await downloadPdf({
          filename: `soldeo-dettes-${todayIso()}.pdf`, title: 'Mes dettes — Soldeo',
          headers: ['Date', 'Sens', 'Contact', 'Motif', 'Montant', 'Restant', 'Échéance', 'Statut'],
          rows: rows.map((r) => [formatDate(r.date), r.sens, r.contact, r.motif ?? '', formatMoney(r.montant, r.devise), formatMoney(r.restant, r.devise),
            r.echeance ? formatDate(r.echeance) : '', STATUS[r.statut] ?? r.statut]),
        });
      }
    } catch (err) { setError(err); } finally { setBusy(null); }
  }
  return (
    <div className="flex flex-wrap items-center gap-2">
      <Button size="sm" variant="secondary" loading={busy === 'csv'} onClick={() => run('csv')}><Download className="size-4" aria-hidden /> CSV</Button>
      <Button size="sm" variant="secondary" loading={busy === 'pdf'} onClick={() => run('pdf')}><Download className="size-4" aria-hidden /> PDF</Button>
      <ErrorAlert error={error} />
    </div>
  );
}
