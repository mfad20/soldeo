import { parsePhoneNumberFromString } from 'libphonenumber-js/min';

/** Indicatifs autorisés au lancement (voir aussi le Send SMS Hook côté serveur). */
export const ALLOWED_COUNTRIES = ['CI'] as const;

export type PhoneParse = { ok: true; e164: string } | { ok: false; error: string };

/** Numéro ivoirien à 10 chiffres (ex. 07 01 02 03 04) → E.164 (+2250701020304). */
export function normalizeCiPhone(raw: string): PhoneParse {
  const trimmed = raw.trim();
  if (!trimmed) return { ok: false, error: 'Saisissez votre numéro.' };
  const digits = trimmed.replace(/[^\d+]/g, '');
  const candidate = digits.startsWith('+') ? digits : digits.startsWith('00') ? `+${digits.slice(2)}` : digits;
  const parsed = parsePhoneNumberFromString(candidate, 'CI');
  if (!parsed || parsed.country !== 'CI' || !parsed.isValid()) {
    return { ok: false, error: 'Numéro ivoirien invalide : 10 chiffres, par exemple 07 01 02 03 04.' };
  }
  return { ok: true, e164: parsed.number };
}

/** Affichage : +225 07 01 02 03 04. */
export function formatPhone(e164: string | null | undefined): string {
  if (!e164) return '';
  const p = parsePhoneNumberFromString(e164);
  return p ? p.formatInternational() : e164;
}

/** Masquage pour les journaux et les écrans partagés : +225 07 •• •• •• 04. */
export function maskPhone(e164: string): string {
  const m = /^\+225(\d{2})(\d{6})(\d{2})$/.exec(e164);
  if (!m) return e164.replace(/\d(?=\d{2})/g, '•');
  return `+225 ${m[1]} •• •• •• ${m[3]}`;
}
