import { appEnv, type Env, HttpError } from '../env.ts';
import { mockProvider } from './mock.ts';
import { cinetpay, orangeMoney, wave } from './pending.ts';
import type { PaymentProvider } from './provider.ts';

export function getProvider(env: Env, name: string): PaymentProvider {
  if (name === 'mock') {
    if (appEnv(env) === 'production') throw new HttpError(403, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE', 'mock refusé en production');
    return mockProvider(env.get('APP_ORIGIN') ?? 'http://localhost:5173');
  }
  if (name === 'cinetpay') return cinetpay;
  if (name === 'wave') return wave;
  if (name === 'orange_money') return orangeMoney;
  throw new HttpError(400, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE', name);
}

/** Prestataire actif : PAYMENT_PROVIDER, « mock » par défaut hors production, obligatoire en production. */
export function activeProviderName(env: Env): string {
  const v = env.get('PAYMENT_PROVIDER');
  if (v) return v;
  if (appEnv(env) === 'production') throw new HttpError(503, 'SOLDEO_PAYMENT_PROVIDER_UNAVAILABLE', 'PAYMENT_PROVIDER absent');
  return 'mock';
}
