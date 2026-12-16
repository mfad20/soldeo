import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSession } from '@/modules/auth';
import * as api from './api';

export function useInvalidateGroup() {
  const qc = useQueryClient();
  return () => Promise.all([
    qc.invalidateQueries({ queryKey: ['groups'] }),
    qc.invalidateQueries({ queryKey: ['group'] }),
    qc.invalidateQueries({ queryKey: ['dashboard'] }),
    qc.invalidateQueries({ queryKey: ['history'] }),
    qc.invalidateQueries({ queryKey: ['entitlements'] }),
  ]);
}

export function useMyGroups(includeArchived = false) {
  const { session } = useSession();
  const uid = session?.user.id;
  return useQuery({ queryKey: ['groups', uid, { includeArchived }], queryFn: () => api.listMyGroups(uid!, includeArchived), enabled: !!uid });
}
export function useGroup(id: string | undefined) {
  return useQuery({ queryKey: ['group', id], queryFn: () => api.getGroup(id!), enabled: !!id });
}
export function useMembers(groupId: string | undefined) {
  return useQuery({ queryKey: ['group', groupId, 'members'], queryFn: () => api.listMembers(groupId!), enabled: !!groupId });
}
export function useBalances(groupId: string | undefined) {
  return useQuery({ queryKey: ['group', groupId, 'balances'], queryFn: () => api.getBalances(groupId!), enabled: !!groupId });
}
export function useInvitations(groupId: string | undefined, enabled: boolean) {
  return useQuery({ queryKey: ['group', groupId, 'invitations'], queryFn: () => api.listInvitations(groupId!), enabled: !!groupId && enabled });
}

/** Membre de l'appelant dans le groupe (null s'il n'en fait plus partie). */
export function useMyMembership(groupId: string | undefined) {
  const { session } = useSession();
  const members = useMembers(groupId);
  const me = members.data?.find((m) => m.user_id === session?.user.id && m.status === 'active') ?? null;
  return { me, isAdmin: me?.role === 'admin', members };
}

function useGroupMutation<TArgs, TResult>(fn: (a: TArgs) => Promise<TResult>) {
  const invalidate = useInvalidateGroup();
  return useMutation({ mutationFn: fn, onSuccess: invalidate });
}

export const useCreateGroup = () => useGroupMutation(api.createGroup);
export const useUpdateGroup = () => useGroupMutation(api.updateGroup);
export const useArchiveGroup = () => useGroupMutation(api.archiveGroup);
export const useAddPlaceholder = () => useGroupMutation(({ groupId, name }: { groupId: string; name: string }) => api.addPlaceholder(groupId, name));
export const useSetMemberRole = () => useGroupMutation(({ memberId, role }: { memberId: string; role: 'admin' | 'member' }) => api.setMemberRole(memberId, role));
export const useRemoveMember = () => useGroupMutation(api.removeMember);
export const useLeaveGroup = () => useGroupMutation(api.leaveGroup);
export const useCreateInvitation = () => useGroupMutation(({ groupId, claimMemberId }: { groupId: string; claimMemberId: string | null }) => api.createInvitation(groupId, claimMemberId));
export const useRevokeInvitation = () => useGroupMutation(api.revokeInvitation);
