import { useState } from 'react';
import { Download } from 'lucide-react';
import { Button, ErrorAlert } from '@/components/ui';
import { downloadCsv } from '@/services/exports/csv';
import { todayIso } from '@/lib/dates';
import { exportGroup } from '../api';

/** Export de l'historique du groupe (CSV), proposé à tout membre, notamment avant de partir. */
export function GroupExportButton({ groupId, groupName }: { groupId: string; groupName: string }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  async function run() {
    setBusy(true); setError(null);
    try {
      const data = await exportGroup(groupId);
      const rows: unknown[][] = [
        ...data.expenses.map((e) => ['Dépense', e.date, e.titre, e.payeur, '', e.montant, data.group.currency, e.statut]),
        ...data.settlements.map((s) => ['Règlement', s.date, '', s.de, s.vers, s.montant, data.group.currency, s.statut]),
        [], ['Solde', '', '', 'Membre', '', 'Solde net', '', ''],
        ...data.balances.map((b) => ['Solde', todayIso(), '', b.membre, '', b.solde, data.group.currency, '']),
      ];
      const slug = groupName.toLowerCase().normalize('NFD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
      downloadCsv(`soldeo-${slug || 'groupe'}-${todayIso()}.csv`, ['Type', 'Date', 'Titre', 'Payeur / de', 'Vers', 'Montant', 'Devise', 'Statut'], rows);
    } catch (err) { setError(err); } finally { setBusy(false); }
  }
  return (
    <div>
      <Button variant="secondary" size="sm" loading={busy} onClick={run}><Download className="size-4" aria-hidden /> Exporter l’historique (CSV)</Button>
      <ErrorAlert error={error} className="mt-2" />
    </div>
  );
}
