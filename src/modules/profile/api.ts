import { rpc, supabase } from '@/services/supabase/client';
import type { Entitlements, NotificationPreferences, Profile } from '@/types/database';

export async function fetchMyProfile(userId: string): Promise<Profile | null> {
  const { data, error } = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
  if (error) throw error;
  return data as Profile | null;
}

export async function updateMyProfile(userId: string, patch: Pick<Profile, 'first_name' | 'last_name'> & Partial<Pick<Profile, 'preferred_currency'>>) {
  const { error } = await supabase.from('profiles').update(patch).eq('id', userId);
  if (error) throw error;
}

export async function fetchPreferences(userId: string): Promise<NotificationPreferences | null> {
  const { data, error } = await supabase.from('notification_preferences').select('*').eq('user_id', userId).maybeSingle();
  if (error) throw error;
  return data as NotificationPreferences | null;
}

export async function updatePreferences(userId: string, patch: Partial<Omit<NotificationPreferences, 'user_id'>>) {
  const { error } = await supabase.from('notification_preferences').update(patch).eq('user_id', userId);
  if (error) throw error;
}

/** Changement de numéro : Supabase envoie un OTP au NOUVEAU numéro ; la recopie dans profiles se fait par déclencheur. */
export async function requestPhoneChange(newPhoneE164: string) {
  const { error } = await supabase.auth.updateUser({ phone: newPhoneE164 });
  if (error) throw error;
}

export async function confirmPhoneChange(newPhoneE164: string, code: string) {
  const { error } = await supabase.auth.verifyOtp({ phone: newPhoneE164, token: code, type: 'phone_change' });
  if (error) throw error;
}

export async function deleteMyAccount() {
  const { error } = await supabase.functions.invoke('account-delete', { body: { confirm: 'SUPPRIMER' } });
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' });
}

export function fetchEntitlements(): Promise<Entitlements> {
  return rpc<Entitlements>('get_my_entitlements');
}
