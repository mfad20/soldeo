import { describe, expect, it } from 'vitest';
import { escapeCsvCell, toCsv } from '@/services/exports/csv';

describe('export CSV', () => {
  it('neutralise les formules', () => {
    expect(escapeCsvCell('=HYPERLINK("http://x")')).toBe(`"'=HYPERLINK(""http://x"")"`);
    expect(escapeCsvCell('+225')).toBe("'+225");
    expect(escapeCsvCell('-5')).toBe("'-5");
    expect(escapeCsvCell('@SUM(A1)')).toBe("'@SUM(A1)");
  });
  it('échappe séparateurs et guillemets', () => {
    expect(escapeCsvCell('a;b')).toBe('"a;b"');
    expect(escapeCsvCell('dit "oui"')).toBe('"dit ""oui"""');
  });
  it('produit un BOM et des lignes CRLF', () => {
    const csv = toCsv(['Nom', 'Montant'], [['Awa', 1000]]);
    expect(csv.startsWith('\uFEFF')).toBe(true);
    expect(csv).toContain('Nom;Montant\r\nAwa;1000\r\n');
  });
});
