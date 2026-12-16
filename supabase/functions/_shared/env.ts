export type AppEnv = 'development' | 'staging' | 'production';

export interface Env {
  get(name: string): string | undefined;
}

export const denoEnv: Env = { get: (n) => Deno.env.get(n) };

export function appEnv(env: Env): AppEnv {
  const v = env.get('APP_ENV');
  // Par prudence, une valeur absente ou inconnue est traitée comme la production.
  return v === 'development' || v === 'staging' ? v : 'production';
}

export function required(env: Env, name: string): string {
  const v = env.get(name);
  if (!v) throw new HttpError(500, 'SOLDEO_SERVER_MISCONFIGURED', `Variable ${name} absente`);
  return v;
}

export class HttpError extends Error {
  constructor(readonly status: number, readonly code: string, readonly detail?: string) {
    super(code);
  }
}
