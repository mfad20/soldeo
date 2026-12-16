import { Webhook } from 'npm:standardwebhooks@1.0.0';
import { appEnv, type Env } from '../_shared/env.ts';
import { json } from '../_shared/http.ts';

/** Envoi d'un SMS par un fournisseur. Aucun fournisseur n'est encore contractualisé (docs/SMS.md). */
export interface SmsSender {
  readonly name: string;
  send(phoneE164: string, text: string): Promise<void>;
}

export interface Ctx { env: Env; sender: SmsSender | null }

interface HookPayload { user?: { phone?: string }; sms?: { otp?: string } }

const hookError = (http_code: number, message: string) => json({ error: { http_code, message } }, http_code);

/** Masque un numéro pour les journaux : +225 07 •• •• •• 04. */
export function maskPhone(e164: string): string {
  return e164.length > 6 ? `${e164.slice(0, 6)}••••${e164.slice(-2)}` : '••••';
}

/**
 * Hook « Send SMS » de Supabase Auth. La signature (Standard Webhooks) est vérifiée,
 * seuls les numéros ivoiriens (+225, 10 chiffres) sont acceptés, et le code n'est jamais journalisé.
 */
export async function handler(req: Request, ctx: Ctx): Promise<Response> {
  if (req.method !== 'POST') return hookError(405, 'Méthode non autorisée');
  const secret = ctx.env.get('SEND_SMS_HOOK_SECRET');
  if (!secret) return hookError(500, 'Hook non configuré');
  const raw = await req.text();
  let payload: HookPayload;
  try {
    payload = new Webhook(secret.replace(/^v1,whsec_/, '')).verify(raw, Object.fromEntries(req.headers)) as HookPayload;
  } catch {
    return hookError(401, 'Signature invalide');
  }
  const digits = (payload.user?.phone ?? '').replace(/\D/g, '');
  const otp = payload.sms?.otp ?? '';
  if (!/^225\d{10}$/.test(digits)) return hookError(400, 'Seuls les numéros de Côte d’Ivoire (+225) sont acceptés.');
  if (!/^\d{6}$/.test(otp)) return hookError(400, 'Code invalide');
  const phone = `+${digits}`;

  if (!ctx.sender) {
    console.warn('SMS non envoyé : aucun fournisseur configuré', maskPhone(phone), appEnv(ctx.env));
    return hookError(503, 'Envoi de SMS indisponible pour le moment.');
  }
  try {
    await ctx.sender.send(phone, `Soldeo : votre code est ${otp}. Il expire dans quelques minutes. Ne le communiquez à personne.`);
    console.log('SMS envoyé', ctx.sender.name, maskPhone(phone));
    return json({});
  } catch (err) {
    console.error('Échec SMS', ctx.sender.name, maskPhone(phone), (err as Error).name);
    return hookError(502, 'Le SMS n’a pas pu être envoyé. Réessayez.');
  }
}
