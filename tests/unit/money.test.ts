import { describe, expect, it } from 'vitest';
import fc from 'fast-check';
import { formatAmountTyping, formatMoney, parseAmountInput, previewEqualSplit } from '@/lib/money';

describe('parseAmountInput', () => {
  it('accepte « 10 000 » et les espaces insécables', () => {
    expect(parseAmountInput('10 000')).toEqual({ ok: true, value: 10000 });
    expect(parseAmountInput('10\u202F000')).toEqual({ ok: true, value: 10000 });
  });
  it('refuse « 10.000 » plutôt que de le lire comme 10', () => {
    expect(parseAmountInput('10.000').ok).toBe(false);
  });
  it('refuse les décimales', () => {
    expect(parseAmountInput('10,5').ok).toBe(false);
  });
  it('refuse zéro, le vide, les lettres et le dépassement du plafond', () => {
    expect(parseAmountInput('0').ok).toBe(false);
    expect(parseAmountInput('').ok).toBe(false);
    expect(parseAmountInput('12a').ok).toBe(false);
    expect(parseAmountInput('-5').ok).toBe(false);
    expect(parseAmountInput('1000000000001').ok).toBe(false);
    expect(parseAmountInput('1000000000000')).toEqual({ ok: true, value: 1_000_000_000_000 });
  });
});

describe('formatMoney', () => {
  it('formate sans décimale avec séparateur de milliers', () => {
    const s = formatMoney(1234567, 'XOF').replace(/[\u00A0\u202F]/g, ' ');
    expect(s).toMatch(/1 234 567/);
    expect(s).not.toMatch(/[.,]\d/);
  });
  it('affiche un tiret pour une valeur absente', () => {
    expect(formatMoney(null)).toBe('—');
  });
});

describe('formatAmountTyping', () => {
  it('ajoute les espaces de milliers pendant la saisie', () => {
    expect(formatAmountTyping('40000')).toBe('40 000');
    expect(formatAmountTyping('007')).toBe('7');
  });
});

describe('previewEqualSplit (même règle que le serveur, D5)', () => {
  it('10 000 à 3 → 3 334, 3 333, 3 333', () => {
    expect(previewEqualSplit(10000, 3)).toEqual([3334, 3333, 3333]);
  });
  it('40 000 à 4 → 10 000 chacun', () => {
    expect(previewEqualSplit(40000, 4)).toEqual([10000, 10000, 10000, 10000]);
  });
  it('propriété : somme exacte, écart maximal de 1 FCFA', () => {
    fc.assert(fc.property(fc.integer({ min: 1, max: 1_000_000_000_000 }), fc.integer({ min: 1, max: 50 }), (amount, n) => {
      const parts = previewEqualSplit(amount, n);
      expect(parts.reduce((a, b) => a + b, 0)).toBe(amount);
      expect(Math.max(...parts) - Math.min(...parts)).toBeLessThanOrEqual(1);
    }), { numRuns: 1000 });
  });
});
