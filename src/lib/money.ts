/** Montants en FCFA entiers (XOF, XAF : aucune décimale). */
export const MAX_AMOUNT = 1_000_000_000_000;

const formatters = new Map<string, Intl.NumberFormat>();

function formatter(currency: string): Intl.NumberFormat {
  let f = formatters.get(currency);
  if (!f) {
    f = new Intl.NumberFormat('fr-CI', { style: 'currency', currency, maximumFractionDigits: 0, minimumFractionDigits: 0 });
    formatters.set(currency, f);
  }
  return f;
}

/** Seule fonction de formatage des montants de l'application. */
export function formatMoney(amount: number | null | undefined, currency = 'XOF'): string {
  if (amount === null || amount === undefined || !Number.isFinite(amount)) return '—';
  return formatter(currency).format(amount);
}

export function formatSignedMoney(amount: number, currency = 'XOF'): string {
  const abs = formatMoney(Math.abs(amount), currency);
  if (amount > 0) return `+${abs}`;
  if (amount < 0) return `−${abs}`;
  return abs;
}

export type AmountParse = { ok: true; value: number } | { ok: false; error: string };

/**
 * Lit une saisie de montant : chiffres et espaces uniquement.
 * « 10.000 » et « 10,5 » sont refusés plutôt que devinés (10 ou 10 000 ?).
 */
export function parseAmountInput(raw: string): AmountParse {
  const s = raw.replace(/[\s\u00A0\u202F]/g, '');
  if (s === '') return { ok: false, error: 'Saisissez un montant.' };
  if (/[.,]/.test(s)) return { ok: false, error: 'Saisissez un montant entier, sans point ni virgule (ex. 10 000).' };
  if (!/^\d+$/.test(s)) return { ok: false, error: 'Le montant ne doit contenir que des chiffres.' };
  if (s.length > 13) return { ok: false, error: 'Montant trop élevé.' };
  const value = Number(s);
  if (value <= 0) return { ok: false, error: 'Le montant doit être supérieur à 0.' };
  if (value > MAX_AMOUNT) return { ok: false, error: 'Montant trop élevé.' };
  return { ok: true, value };
}

/** Formate la saisie en cours avec des espaces de milliers (« 10000 » → « 10 000 »). */
export function formatAmountTyping(raw: string): string {
  const digits = raw.replace(/[^\d.,]/g, '');
  if (/[.,]/.test(digits)) return raw;
  return digits.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

/**
 * Aperçu de répartition égale, identique à l'algorithme serveur (D5) :
 * le reste est distribué 1 FCFA par personne aux premiers (ordre donné).
 * Le serveur recalcule et fait foi.
 */
export function previewEqualSplit(amount: number, count: number): number[] {
  if (count <= 0 || !Number.isInteger(amount) || amount <= 0) return [];
  const q = Math.floor(amount / count);
  const r = amount % count;
  return Array.from({ length: count }, (_, i) => q + (i < r ? 1 : 0));
}
