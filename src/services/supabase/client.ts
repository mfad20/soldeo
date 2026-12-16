import { createClient } from '@supabase/supabase-js';

const url = import.meta.env.VITE_SUPABASE_URL as string | undefined;
const publishableKey = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY as string | undefined;

export const isSupabaseConfigured = Boolean(url && publishableKey);

/**
 * Client Supabase : clé publishable uniquement. Les droits sont portés par la RLS et
 * les fonctions SQL ; aucune règle financière n'est appliquée ici.
 */
export const supabase = createClient(url ?? 'http://localhost:54321', publishableKey ?? 'public-anon-placeholder', {
  auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false, storageKey: 'soldeo.auth' },
});

export const APP_ENV = (import.meta.env.VITE_APP_ENV as string | undefined) ?? 'development';

/** Appel RPC : lève l'erreur PostgREST telle quelle (traduite par lib/errors). */
export async function rpc<T>(fn: string, args?: Record<string, unknown>): Promise<T> {
  const { data, error } = await supabase.rpc(fn, args);
  if (error) throw error;
  return data as T;
}
