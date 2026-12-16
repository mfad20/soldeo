import { describe, expect, it } from 'vitest';
import { buildPdf } from '@/services/exports/pdf';
import { formatMoney } from '@/lib/money';

const latin1 = (doc: Awaited<ReturnType<typeof buildPdf>>) => doc.output();

describe('export PDF', () => {
  it('produit un PDF A4 lisible avec titre, en-têtes et montants', async () => {
    const doc = await buildPdf({
      title: 'Mes dettes', subtitle: 'Exporté le 16/12/2026 — Soldeo',
      headers: ['Contact', 'Sens', 'Montant', 'Restant'],
      rows: [['Yao', 'Prêt', formatMoney(15000, 'XOF'), formatMoney(10000, 'XOF')]],
    });
    const out = latin1(doc);
    expect(out.startsWith('%PDF-')).toBe(true);
    expect(doc.getNumberOfPages()).toBe(1);
    expect(doc.internal.pageSize.getWidth()).toBeCloseTo(595.28, 1);
    for (const t of ['Mes dettes', 'Contact', 'Restant', 'Yao']) expect(out).toContain(t);
    // Espaces insécables des montants français remplacés par des espaces simples.
    expect(out).toContain('15 000');
    expect(out).not.toMatch(/[\u202F]/);
  });

  it('passe en paysage au-delà de 6 colonnes et pagine les longues listes', async () => {
    const doc = await buildPdf({
      title: 'Groupe', headers: ['Date', 'Titre', 'Payé par', 'Montant', 'Part', 'Catégorie', 'Statut'],
      rows: Array.from({ length: 120 }, (_, i) => [`2026-12-${(i % 28) + 1}`, `Dépense ${i}`, 'Awa', 1000, 334, 'Courses', 'Active']),
    });
    expect(doc.internal.pageSize.getWidth()).toBeGreaterThan(doc.internal.pageSize.getHeight());
    expect(doc.getNumberOfPages()).toBeGreaterThan(2);
    expect(latin1(doc)).toContain('Dépense 119');
  });
});
