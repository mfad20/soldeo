import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Crown, LogOut, UserMinus, UserPlus, UserRoundPlus } from 'lucide-react';
import { Button, Card, CardTitle, ErrorAlert, Field, Input, Modal, StatusBadge } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import type { ExpenseGroup, GroupMember, MemberBalance } from '@/types/database';
import { useAddPlaceholder, useInvitations, useLeaveGroup, useRemoveMember, useRevokeInvitation, useSetMemberRole } from '../hooks';
import { InviteDialog } from './InviteDialog';
import { GroupExportButton } from './GroupExportButton';
import { settled } from '@/lib/settled';

interface Props { group: ExpenseGroup; members: GroupMember[]; balances: MemberBalance[]; me: GroupMember; isAdmin: boolean }

export function MembersPanel({ group, members, balances, me, isAdmin }: Props) {
  const navigate = useNavigate();
  const archived = !!group.archived_at;
  const { data: invitations } = useInvitations(group.id, isAdmin);
  const addPlaceholder = useAddPlaceholder();
  const setRole = useSetMemberRole();
  const remove = useRemoveMember();
  const leave = useLeaveGroup();
  const revoke = useRevokeInvitation();
  const [invite, setInvite] = useState<{ open: boolean; claim: GroupMember | null }>({ open: false, claim: null });
  const [placeholderOpen, setPlaceholderOpen] = useState(false);
  const [placeholderName, setPlaceholderName] = useState('');
  const [leaveOpen, setLeaveOpen] = useState(false);
  const active = members.filter((m) => m.status === 'active');
  const myNet = balances.find((b) => b.member_id === me.id)?.net ?? 0;
  const pendingInvites = (invitations ?? []).filter((i) => i.status === 'pending' && new Date(i.expires_at) > new Date());

  async function submitPlaceholder(e: React.FormEvent) {
    e.preventDefault();
    if (!placeholderName.trim()) return;
    if (!(await settled(addPlaceholder.mutateAsync({ groupId: group.id, name: placeholderName.trim() }))).ok) return;
    setPlaceholderName(''); setPlaceholderOpen(false);
  }

  return (
    <div className="space-y-4">
      <Card>
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <CardTitle>{active.length} membre{active.length > 1 ? 's' : ''}</CardTitle>
          {isAdmin && !archived && (
            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setInvite({ open: true, claim: null })}><UserPlus className="size-4" aria-hidden /> Inviter</Button>
              <Button size="sm" variant="secondary" onClick={() => setPlaceholderOpen(true)}><UserRoundPlus className="size-4" aria-hidden /> Membre sans compte</Button>
            </div>
          )}
        </div>
        <ul className="divide-y divide-line">
          {active.map((m) => {
            const net = balances.find((b) => b.member_id === m.id)?.net ?? 0;
            return (
              <li key={m.id} className="flex flex-wrap items-center gap-2 py-2.5">
                <span className="min-w-0 flex-1 truncate font-medium">{m.display_name}{m.id === me.id && ' (vous)'}</span>
                {m.role === 'admin' && <StatusBadge tone="info"><Crown className="mr-1 size-3" aria-hidden />Admin</StatusBadge>}
                {m.user_id === null && <StatusBadge>Non inscrit</StatusBadge>}
                {isAdmin && !archived && m.id !== me.id && (
                  <div className="flex gap-1">
                    {m.user_id === null && <Button size="sm" variant="ghost" onClick={() => setInvite({ open: true, claim: m })}>Inviter</Button>}
                    {m.user_id !== null && (
                      <Button size="sm" variant="ghost" onClick={() => setRole.mutate({ memberId: m.id, role: m.role === 'admin' ? 'member' : 'admin' })}>
                        {m.role === 'admin' ? 'Retirer admin' : 'Nommer admin'}
                      </Button>
                    )}
                    <Button size="sm" variant="ghost" aria-label={`Retirer ${m.display_name}`} title={net !== 0 ? 'Solde non nul' : undefined}
                      disabled={net !== 0} onClick={() => remove.mutate(m.id)}><UserMinus className="size-4" aria-hidden /></Button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <ErrorAlert error={setRole.error ?? remove.error} />
        {members.some((m) => m.status !== 'active') && (
          <p className="mt-3 text-xs text-muted">Anciens membres : {members.filter((m) => m.status !== 'active').map((m) => m.display_name).join(', ')}. Leur historique reste dans le groupe.</p>
        )}
      </Card>

      {isAdmin && pendingInvites.length > 0 && (
        <Card>
          <CardTitle className="mb-2">Liens en attente</CardTitle>
          <ul className="divide-y divide-line">
            {pendingInvites.map((i) => (
              <li key={i.id} className="flex items-center justify-between gap-3 py-2 text-sm">
                <span>{i.claim_member_id ? `Pour ${members.find((m) => m.id === i.claim_member_id)?.display_name}` : 'Lien simple'} · expire le {formatDateTime(i.expires_at)}</span>
                <Button size="sm" variant="ghost" onClick={() => revoke.mutate(i.id)}>Révoquer</Button>
              </li>
            ))}
          </ul>
        </Card>
      )}

      <Card className="flex flex-wrap items-center justify-between gap-3">
        <GroupExportButton groupId={group.id} groupName={group.name} />
        {!archived && (
          <Button variant="ghost" className="text-negative hover:bg-negative-bg" onClick={() => setLeaveOpen(true)}><LogOut className="size-4" aria-hidden /> Quitter le groupe</Button>
        )}
      </Card>

      <InviteDialog open={invite.open} onOpenChange={(o) => setInvite((s) => ({ ...s, open: o }))} groupId={group.id} groupName={group.name} claimMember={invite.claim} />
      <Modal open={placeholderOpen} onOpenChange={setPlaceholderOpen} title="Ajouter un membre sans compte"
        description="Pour une personne qui n’utilise pas Soldeo. Vous pourrez l’inviter plus tard : son compte sera rattaché à ce membre.">
        <form onSubmit={submitPlaceholder} className="space-y-4">
          <Field label="Nom">{(id) => <Input id={id} value={placeholderName} onChange={(e) => setPlaceholderName(e.target.value)} maxLength={80} />}</Field>
          <ErrorAlert error={addPlaceholder.error} />
          <Button type="submit" block loading={addPlaceholder.isPending} disabled={!placeholderName.trim()}>Ajouter</Button>
        </form>
      </Modal>
      <Modal open={leaveOpen} onOpenChange={setLeaveOpen} title="Quitter le groupe"
        description={myNet !== 0 ? 'Votre solde doit être nul pour quitter le groupe : réglez d’abord ce que vous devez ou ce qu’on vous doit.' : 'Vous ne verrez plus ce groupe. Exportez son historique avant de partir si vous le souhaitez.'}>
        <div className="space-y-4">
          <GroupExportButton groupId={group.id} groupName={group.name} />
          <ErrorAlert error={leave.error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setLeaveOpen(false)}>Rester</Button>
            <Button variant="danger" disabled={myNet !== 0} loading={leave.isPending}
              onClick={async () => { if (!(await settled(leave.mutateAsync(group.id))).ok) return; navigate('/app/groupes', { replace: true }); }}>Quitter</Button>
          </div>
        </div>
      </Modal>
    </div>
  );
}
