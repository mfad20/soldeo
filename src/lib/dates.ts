const dateFmt = new Intl.DateTimeFormat('fr-CI', { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
const dateTimeFmt = new Intl.DateTimeFormat('fr-CI', { dateStyle: 'medium', timeStyle: 'short' });
const monthFmt = new Intl.DateTimeFormat('fr-CI', { month: 'short', year: '2-digit', timeZone: 'UTC' });

/** Date du jour en Côte d'Ivoire (UTC+0), au format AAAA-MM-JJ. */
export function todayIso(): string {
  return new Date().toISOString().slice(0, 10);
}

export function formatDate(iso: string | null | undefined): string {
  if (!iso) return '—';
  return dateFmt.format(new Date(iso.length === 10 ? `${iso}T00:00:00Z` : iso));
}

export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  return dateTimeFmt.format(new Date(iso));
}

export function formatMonth(yyyyMm: string): string {
  return monthFmt.format(new Date(`${yyyyMm}-01T00:00:00Z`));
}

/** Jours entre aujourd'hui et une date (négatif si passée). */
export function daysFromToday(iso: string): number {
  const today = Date.parse(`${todayIso()}T00:00:00Z`);
  return Math.round((Date.parse(`${iso}T00:00:00Z`) - today) / 86_400_000);
}
