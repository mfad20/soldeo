import { rpc, supabase } from '@/services/supabase/client';
import type { ExpenseGroup, GroupInvitation, GroupMember, MemberBalance, MemberRole } from '@/types/database';

export interface MyGroup extends ExpenseGroup { my_net: number; my_member_id: string; my_role: MemberRole; member_count: number }

export async function listMyGroups(userId: string, includeArchived: boolean): Promise<MyGroup[]> {
  let q = supabase.from('expense_groups').select('*').order('created_at', { ascending: false });
  if (!includeArchived) q = q.is('archived_at', null);
  const [groups, members, balances] = await Promise.all([
    q, supabase.from('group_members').select('id, group_id, user_id, role, status').eq('status', 'active'),
    supabase.from('group_member_balances').select('group_id, member_id, net').eq('user_id', userId),
  ]);
  if (groups.error) throw groups.error;
  if (members.error) throw members.error;
  if (balances.error) throw balances.error;
  const mem = members.data as Pick<GroupMember, 'id' | 'group_id' | 'user_id' | 'role'>[];
  const bal = balances.data as { group_id: string; member_id: string; net: number }[];
  return (groups.data as ExpenseGroup[]).map((g) => {
    const mine = mem.find((m) => m.group_id === g.id && m.user_id === userId);
    return {
      ...g,
      my_member_id: mine?.id ?? '',
      my_role: mine?.role ?? 'member',
      my_net: bal.find((b) => b.group_id === g.id && b.member_id === mine?.id)?.net ?? 0,
      member_count: mem.filter((m) => m.group_id === g.id).length,
    };
  });
}

export async function getGroup(id: string): Promise<ExpenseGroup | null> {
  const { data, error } = await supabase.from('expense_groups').select('*').eq('id', id).maybeSingle();
  if (error) throw error;
  return data as ExpenseGroup | null;
}

export async function listMembers(groupId: string): Promise<GroupMember[]> {
  const { data, error } = await supabase.from('group_members').select('*').eq('group_id', groupId).order('joined_at').order('id');
  if (error) throw error;
  return data as GroupMember[];
}

export function getBalances(groupId: string): Promise<MemberBalance[]> {
  return rpc<MemberBalance[]>('get_group_balances', { p_group_id: groupId });
}

export function createGroup(i: { name: string; currency: string; description: string | null; idempotencyKey: string }): Promise<ExpenseGroup> {
  return rpc<ExpenseGroup>('create_group', { p_name: i.name, p_currency: i.currency, p_idempotency_key: i.idempotencyKey, p_description: i.description });
}

export function updateGroup(i: { id: string; name: string; description: string | null; currency: string | null }): Promise<ExpenseGroup> {
  return rpc<ExpenseGroup>('update_group', { p_group_id: i.id, p_name: i.name, p_description: i.description, p_currency: i.currency });
}

export const archiveGroup = (id: string) => rpc<ExpenseGroup>('archive_group', { p_group_id: id });
export const addPlaceholder = (groupId: string, name: string) => rpc<GroupMember>('add_placeholder_member', { p_group_id: groupId, p_display_name: name });
export const setMemberRole = (memberId: string, role: MemberRole) => rpc<GroupMember>('set_member_role', { p_member_id: memberId, p_role: role });
export const removeMember = (memberId: string) => rpc<GroupMember>('remove_member', { p_member_id: memberId });
export const leaveGroup = (groupId: string) => rpc<GroupMember>('leave_group', { p_group_id: groupId });

export interface CreatedInvitation { invitation_id: string; token: string; expires_at: string }
export const createInvitation = (groupId: string, claimMemberId: string | null) =>
  rpc<CreatedInvitation>('create_invitation', { p_group_id: groupId, p_claim_member_id: claimMemberId });
export const revokeInvitation = (id: string) => rpc<void>('revoke_invitation', { p_invitation_id: id });

export async function listInvitations(groupId: string): Promise<GroupInvitation[]> {
  const { data, error } = await supabase.from('group_invitations')
    .select('id, group_id, claim_member_id, expires_at, status, accepted_at, created_at')
    .eq('group_id', groupId).order('created_at', { ascending: false }).limit(50);
  if (error) throw error;
  return data as GroupInvitation[];
}

export interface GroupExport {
  group: { name: string; currency: string };
  expenses: { date: string; titre: string; montant: number; payeur: string; categorie: string; statut: string }[];
  settlements: { date: string; de: string; vers: string; montant: number; statut: string }[];
  balances: { membre: string; paye: number; parts: number; verse: number; recu: number; solde: number }[];
}
export const exportGroup = (groupId: string) => rpc<GroupExport>('export_group', { p_group_id: groupId });
