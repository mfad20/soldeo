import postgres from 'npm:postgres@3.4.7';
import { type Env, required } from './env.ts';

export type Sql = ReturnType<typeof postgres>;

let cached: Sql | null = null;

/**
 * Connexion directe à PostgreSQL (SUPABASE_DB_URL, fournie par Supabase aux Edge Functions).
 * Le schéma billing n'est pas exposé par l'API : seules ces fonctions serveur l'atteignent.
 */
export function getSql(env: Env): Sql {
  cached ??= postgres(required(env, 'SUPABASE_DB_URL'), { max: 3, prepare: false, idle_timeout: 20 });
  return cached;
}
