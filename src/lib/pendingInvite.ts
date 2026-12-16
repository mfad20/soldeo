/**
 * Jeton d'invitation en attente pendant la connexion OTP : gardé en mémoire de session
 * (onglet courant), jamais dans l'URL après la première lecture ni dans le stockage durable.
 */
const KEY = 'soldeo.pendingInvite';

export function savePendingInvite(token: string): void {
  sessionStorage.setItem(KEY, token);
}
export function readPendingInvite(): string | null {
  return sessionStorage.getItem(KEY);
}
export function clearPendingInvite(): void {
  sessionStorage.removeItem(KEY);
}
