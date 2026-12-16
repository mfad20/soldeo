import { supabase } from '@/services/supabase/client';
import type { Contact } from '@/types/database';

export async function listContacts(includeArchived = false): Promise<Contact[]> {
  let q = supabase.from('contacts').select('*').order('display_name');
  if (!includeArchived) q = q.is('archived_at', null);
  const { data, error } = await q;
  if (error) throw error;
  return data as Contact[];
}

export async function createContact(input: { display_name: string; phone_e164: string | null; note: string | null }): Promise<Contact> {
  const { data, error } = await supabase.from('contacts').insert(input).select().single();
  if (error) throw error;
  return data as Contact;
}

export async function updateContact(id: string, patch: Partial<Pick<Contact, 'display_name' | 'phone_e164' | 'note' | 'archived_at'>>) {
  const { error } = await supabase.from('contacts').update(patch).eq('id', id);
  if (error) throw error;
}
