import { rpc, supabase } from '@/services/supabase/client';
import type { Expense, ExpenseCategory, ExpenseSplit, SplitMethod } from '@/types/database';

export interface ExpenseWithSplits extends Expense { expense_splits: Pick<ExpenseSplit, 'member_id' | 'share_amount'>[] }

export async function listExpenses(groupId: string): Promise<ExpenseWithSplits[]> {
  const { data, error } = await supabase.from('expenses').select('*, expense_splits(member_id, share_amount)')
    .eq('group_id', groupId).order('expense_date', { ascending: false }).order('created_at', { ascending: false }).limit(500);
  if (error) throw error;
  return data as ExpenseWithSplits[];
}

export async function getExpense(id: string): Promise<ExpenseWithSplits | null> {
  const { data, error } = await supabase.from('expenses').select('*, expense_splits(member_id, share_amount)').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as ExpenseWithSplits | null;
}

export async function listCategories(): Promise<ExpenseCategory[]> {
  const { data, error } = await supabase.from('expense_categories').select('*').order('sort_order');
  if (error) throw error;
  return data as ExpenseCategory[];
}

export interface ExpenseInput {
  title: string; amount: number; paidBy: string; date: string; method: SplitMethod;
  participants: string[]; customShares: { member_id: string; amount: number }[];
  category: string; description: string | null; idempotencyKey: string;
}

function payload(i: ExpenseInput) {
  return {
    p_title: i.title, p_amount: i.amount, p_paid_by_member_id: i.paidBy, p_expense_date: i.date, p_split_method: i.method,
    p_idempotency_key: i.idempotencyKey,
    p_participants: i.method === 'equal' ? i.participants : null,
    p_custom_shares: i.method === 'custom' ? i.customShares : null,
    p_category: i.category, p_description: i.description,
  };
}

export const createExpense = (groupId: string, i: ExpenseInput) => rpc<Expense>('create_expense', { p_group_id: groupId, ...payload(i) });
export const replaceExpense = (expenseId: string, version: number, i: ExpenseInput) =>
  rpc<Expense>('replace_expense', { p_expense_id: expenseId, p_expected_version: version, ...payload(i) });
export const cancelExpense = (expenseId: string, reason: string) => rpc<Expense>('cancel_expense', { p_expense_id: expenseId, p_reason: reason });
