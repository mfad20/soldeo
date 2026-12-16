import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2';
import { type Env, HttpError, required } from './env.ts';

export type GetUserId = (req: Request) => Promise<string>;

let admin: SupabaseClient | null = null;

/** Client administrateur (clé serveur injectée par Supabase dans les Edge Functions, jamais côté navigateur). */
export function getAdmin(env: Env): SupabaseClient {
  admin ??= createClient(required(env, 'SUPABASE_URL'), required(env, 'SUPABASE_SERVICE_ROLE_KEY'), {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  return admin;
}

/** Vérifie le jeton de l'utilisateur auprès de Supabase Auth (signature, expiration, session révoquée). */
export function supabaseUserVerifier(env: Env): GetUserId {
  return async (req) => {
    const token = (req.headers.get('authorization') ?? '').replace(/^Bearer\s+/i, '');
    if (!token) throw new HttpError(401, 'SOLDEO_NOT_AUTHENTICATED');
    const { data, error } = await getAdmin(env).auth.getUser(token);
    if (error || !data.user) throw new HttpError(401, 'SOLDEO_NOT_AUTHENTICATED');
    return data.user.id;
  };
}
