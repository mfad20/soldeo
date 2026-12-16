import { rpc, supabase } from '@/services/supabase/client';
import type { GroupSettlement, SettlementSuggestion } from '@/types/database';

export async function listSettlements(groupId: string): Promise<GroupSettlement[]> {
  const { data, error } = await supabase.from('group_settlements').select('*').eq('group_id', groupId)
    .order('settled_on', { ascending: false }).order('created_at', { ascending: false }).limit(200);
  if (error) throw error;
  return data as GroupSettlement[];
}

export const suggestSettlements = (groupId: string) => rpc<SettlementSuggestion[]>('suggest_settlements', { p_group_id: groupId });

export interface RecordInput { groupId: string; from: string; to: string; amount: number; date: string; note: string | null; idempotencyKey: string; force?: boolean }
export const recordSettlement = (i: RecordInput) => rpc<GroupSettlement>('record_settlement', {
  p_group_id: i.groupId, p_from_member_id: i.from, p_to_member_id: i.to, p_amount: i.amount, p_settled_on: i.date,
  p_idempotency_key: i.idempotencyKey, p_note: i.note, p_force: i.force ?? false,
});
export const confirmSettlement = (id: string) => rpc<GroupSettlement>('confirm_settlement', { p_settlement_id: id });
export const rejectSettlement = (id: string, reason: string) => rpc<GroupSettlement>('reject_settlement', { p_settlement_id: id, p_reason: reason });
export const cancelSettlement = (id: string, reason: string) => rpc<GroupSettlement>('cancel_settlement', { p_settlement_id: id, p_reason: reason });
