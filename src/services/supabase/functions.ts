import { FunctionsHttpError } from '@supabase/supabase-js';
import { supabase } from './client';

/**
 * Appelle une Edge Function. En cas de refus, la fonction répond { code: 'SOLDEO_…' } :
 * on relève ce code pour que lib/errors affiche le bon message.
 */
export async function invokeFunction<T>(name: string, body: unknown): Promise<T> {
  const { data, error } = await supabase.functions.invoke<T>(name, { body: body as Record<string, unknown> });
  if (error) {
    if (error instanceof FunctionsHttpError) {
      const payload = (await (error.context as Response).json().catch(() => null)) as { code?: string } | null;
      if (payload?.code) throw new Error(payload.code);
    }
    throw error;
  }
  return data as T;
}
