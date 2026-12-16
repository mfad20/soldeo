/**
 * Attend une mutation dont l'erreur est déjà affichée par son état (`mutation.error`).
 * Le rejet est absorbé : sans cela, chaque refus du serveur devient une exception non interceptée.
 */
export async function settled<T>(promise: Promise<T>): Promise<{ ok: true; value: T } | { ok: false }> {
  try {
    return { ok: true, value: await promise };
  } catch {
    return { ok: false };
  }
}
