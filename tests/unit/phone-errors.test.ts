import { describe, expect, it } from 'vitest';
import { maskPhone, normalizeCiPhone } from '@/lib/phone';
import { KNOWN_ERROR_CODES, toAppError } from '@/lib/errors';

describe('normalizeCiPhone', () => {
  it('normalise un numéro ivoirien à 10 chiffres', () => {
    expect(normalizeCiPhone('07 01 02 03 04')).toEqual({ ok: true, e164: '+2250701020304' });
    expect(normalizeCiPhone('+225 05 05 05 05 05')).toEqual({ ok: true, e164: '+2250505050505' });
    expect(normalizeCiPhone('002250101020304')).toEqual({ ok: true, e164: '+2250101020304' });
  });
  it('refuse un numéro étranger ou incomplet', () => {
    expect(normalizeCiPhone('+33 6 12 34 56 78').ok).toBe(false);
    expect(normalizeCiPhone('0701').ok).toBe(false);
    expect(normalizeCiPhone('').ok).toBe(false);
  });
  it('masque le numéro', () => {
    expect(maskPhone('+2250701020304')).toBe('+225 07 •• •• •• 04');
  });
});

describe('toAppError', () => {
  it('traduit un code SQL avec son détail', () => {
    const e = toAppError({ message: 'SOLDEO_REPAYMENT_EXCEEDS_REMAINING', details: '15000' });
    expect(e.code).toBe('SOLDEO_REPAYMENT_EXCEEDS_REMAINING');
    expect(e.message.replace(/[\u00A0\u202F]/g, ' ')).toContain('15 000');
  });
  it('ne montre jamais un message technique brut', () => {
    expect(toAppError(new Error('relation "x" does not exist')).message).toBe('Une erreur est survenue. Réessayez.');
  });
  it('couvre chaque code levé par les migrations', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const dir = 'supabase/migrations';
    const sql = readdirSync(dir).map((f) => readFileSync(`${dir}/${f}`, 'utf8')).join('\n');
    const codes = new Set(sql.match(/SOLDEO_[A-Z_]+/g));
    for (const code of codes) expect(KNOWN_ERROR_CODES).toContain(code);
  });
  it('couvre chaque code renvoyé par les Edge Functions', async () => {
    const { readFileSync, readdirSync } = await import('node:fs');
    const files = readdirSync('supabase/functions', { recursive: true, encoding: 'utf8' })
      .filter((f) => f.endsWith('.ts') && !f.includes('tests'));
    const src = files.map((f) => readFileSync(`supabase/functions/${f}`, 'utf8')).join('\n');
    for (const code of new Set(src.match(/SOLDEO_[A-Z_]+/g))) expect(KNOWN_ERROR_CODES).toContain(code);
  });
});
