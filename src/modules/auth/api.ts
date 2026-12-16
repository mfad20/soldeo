import { supabase } from '@/services/supabase/client';

export async function sendOtp(phoneE164: string, captchaToken?: string): Promise<void> {
  const { error } = await supabase.auth.signInWithOtp({
    phone: phoneE164,
    options: { channel: 'sms', shouldCreateUser: true, ...(captchaToken ? { captchaToken } : {}) },
  });
  if (error) throw error;
}

export async function verifyOtp(phoneE164: string, code: string): Promise<void> {
  const { error } = await supabase.auth.verifyOtp({ phone: phoneE164, token: code, type: 'sms' });
  if (error) throw error;
}

/** scope « global » : déconnecte tous les appareils (révoque les jetons de rafraîchissement). */
export async function signOut(scope: 'local' | 'global' = 'local'): Promise<void> {
  const { error } = await supabase.auth.signOut({ scope });
  if (error && scope === 'local') throw error;
}
