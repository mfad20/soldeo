import { rpc, supabase } from '@/services/supabase/client';
import type { Debt, DebtBalance, DebtDirection, DebtRepayment } from '@/types/database';

export interface DebtFilters { direction?: DebtDirection | 'all'; status?: string; search?: string; includeCancelled?: boolean }

export async function listDebts(f: DebtFilters): Promise<DebtBalance[]> {
  let q = supabase.from('debt_balances').select('*').order('occurred_on', { ascending: false }).order('created_at', { ascending: false });
  if (f.direction && f.direction !== 'all') q = q.eq('direction', f.direction);
  if (f.status && f.status !== 'all') q = q.eq('display_status', f.status);
  else if (!f.includeCancelled) q = q.neq('display_status', 'cancelled');
  const search = f.search?.trim();
  if (search) {
    const s = search.replace(/[%_,()]/g, ' ');
    q = q.or(`counterparty_name.ilike.%${s}%,reason.ilike.%${s}%`);
  }
  const { data, error } = await q.limit(500);
  if (error) throw error;
  return data as DebtBalance[];
}

export async function getDebt(id: string): Promise<{ debt: Debt; balance: DebtBalance } | null> {
  const [d, b] = await Promise.all([
    supabase.from('debts').select('*').eq('id', id).maybeSingle(),
    supabase.from('debt_balances').select('*').eq('debt_id', id).maybeSingle(),
  ]);
  if (d.error) throw d.error;
  if (b.error) throw b.error;
  if (!d.data || !b.data) return null;
  return { debt: d.data as Debt, balance: b.data as DebtBalance };
}

/** Dette qui remplace celle-ci (après correction du montant), s'il y en a une. */
export async function getReplacement(id: string): Promise<string | null> {
  const { data, error } = await supabase.from('debts').select('id').eq('replaces_debt_id', id).maybeSingle();
  if (error) throw error;
  return (data as { id: string } | null)?.id ?? null;
}

export async function listRepayments(debtId: string): Promise<DebtRepayment[]> {
  const { data, error } = await supabase.from('debt_repayments').select('*').eq('debt_id', debtId).order('paid_on', { ascending: false }).order('created_at', { ascending: false });
  if (error) throw error;
  return data as DebtRepayment[];
}

export interface CreateDebtInput {
  direction: DebtDirection; amount: number; currency: string; occurredOn: string; dueOn: string | null;
  contactId: string | null; newContactName: string | null; newContactPhone: string | null;
  reason: string | null; comment: string | null; idempotencyKey: string;
}

export function createDebt(i: CreateDebtInput): Promise<Debt> {
  return rpc<Debt>('create_debt', {
    p_direction: i.direction, p_amount: i.amount, p_currency: i.currency, p_occurred_on: i.occurredOn,
    p_idempotency_key: i.idempotencyKey, p_contact_id: i.contactId, p_new_contact_name: i.newContactName,
    p_new_contact_phone: i.newContactPhone, p_reason: i.reason, p_comment: i.comment, p_due_on: i.dueOn,
  });
}

export function updateDebtDetails(i: { id: string; version: number; contactId: string; amount: number; reason: string | null; comment: string | null; dueOn: string | null }): Promise<Debt> {
  return rpc<Debt>('update_debt_details', {
    p_debt_id: i.id, p_expected_version: i.version, p_contact_id: i.contactId, p_principal_amount: i.amount,
    p_reason: i.reason, p_comment: i.comment, p_due_on: i.dueOn,
  });
}

export function recordRepayment(i: { debtId: string; amount: number; paidOn: string; note: string | null; idempotencyKey: string }) {
  return rpc<{ repayment_id: string; remaining: number }>('record_debt_repayment', {
    p_debt_id: i.debtId, p_amount: i.amount, p_paid_on: i.paidOn, p_idempotency_key: i.idempotencyKey, p_note: i.note,
  });
}

export function reverseRepayment(id: string, reason: string) {
  return rpc<{ remaining: number }>('reverse_debt_repayment', { p_repayment_id: id, p_reason: reason });
}

export function replaceDebt(i: { id: string; version: number; amount: number; reason: string; idempotencyKey: string }): Promise<Debt> {
  return rpc<Debt>('replace_debt', { p_debt_id: i.id, p_expected_version: i.version, p_new_amount: i.amount, p_change_reason: i.reason, p_idempotency_key: i.idempotencyKey });
}

export function cancelDebt(id: string, reason: string): Promise<Debt> {
  return rpc<Debt>('cancel_debt', { p_debt_id: id, p_reason: reason });
}

export interface DebtExportRow { date: string; sens: string; contact: string; motif: string | null; montant: number; rembourse: number; restant: number; devise: string; echeance: string | null; statut: string }
export function exportDebts(): Promise<DebtExportRow[]> {
  return rpc<DebtExportRow[]>('export_debts');
}
