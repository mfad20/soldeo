import { useCallback, useState } from 'react';

export function newIdempotencyKey(): string {
  return crypto.randomUUID();
}

/**
 * Clé d'idempotence générée à l'ouverture du formulaire : un double appui ou un renvoi
 * après coupure réseau réutilise la même clé, et le serveur renvoie la ligne déjà créée.
 * `renew()` après un succès, pour la saisie suivante.
 */
export function useIdempotencyKey(): [string, () => void] {
  const [key, setKey] = useState(newIdempotencyKey);
  const renew = useCallback(() => setKey(newIdempotencyKey()), []);
  return [key, renew];
}
