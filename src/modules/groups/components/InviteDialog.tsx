import { useEffect, useState } from 'react';
import { Copy, MessageCircle, Share2 } from 'lucide-react';
import { Alert, Button, ErrorAlert, Modal } from '@/components/ui';
import { formatDateTime } from '@/lib/dates';
import type { GroupMember } from '@/types/database';
import { useCreateInvitation } from '../hooks';
import { settled } from '@/lib/settled';

interface Props { open: boolean; onOpenChange: (o: boolean) => void; groupId: string; groupName: string; claimMember: GroupMember | null }

/**
 * Lien à usage unique, valable 7 jours (D7). Le jeton n'est affiché qu'une fois : il n'est
 * stocké que haché côté serveur. Pour un groupe WhatsApp, générer un lien par personne.
 */
export function InviteDialog({ open, onOpenChange, groupId, groupName, claimMember }: Props) {
  const create = useCreateInvitation();
  const [link, setLink] = useState<{ url: string; expires: string } | null>(null);
  const [copied, setCopied] = useState(false);

  useEffect(() => { if (!open) { setLink(null); setCopied(false); create.reset(); } }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  async function generate() {
    const invResult = await settled(create.mutateAsync({ groupId, claimMemberId: claimMember?.id ?? null }));
    if (!invResult.ok) return;
    const inv = invResult.value;
    setLink({ url: `${window.location.origin}/invite/${inv.token}`, expires: inv.expires_at });
  }
  const message = link ? `Rejoins le groupe « ${groupName} » sur Soldeo pour suivre nos dépenses partagées : ${link.url}` : '';

  async function copy() {
    if (!link) return;
    await navigator.clipboard.writeText(link.url);
    setCopied(true);
  }
  async function nativeShare() {
    if (link && navigator.share) await navigator.share({ title: 'Invitation Soldeo', text: message }).catch(() => undefined);
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange}
      title={claimMember ? `Inviter ${claimMember.display_name}` : 'Inviter une personne'}
      description={claimMember ? 'Le compte de la personne sera rattaché à ce membre et à son historique.' : 'Chaque lien ne sert qu’une seule fois et expire après 7 jours.'}>
      {!link ? (
        <div className="space-y-4">
          <Alert tone="info">Pour inviter plusieurs personnes d’un groupe WhatsApp, créez un lien par personne.</Alert>
          <ErrorAlert error={create.error} />
          <Button block loading={create.isPending} onClick={generate}>Créer le lien</Button>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="break-all rounded-xl bg-canvas p-3 text-sm tabular" aria-label="Lien d’invitation">{link.url}</div>
          <p className="text-sm text-muted">Expire le {formatDateTime(link.expires)}. Ce lien ne sera plus affiché : partagez-le maintenant.</p>
          <div className="grid gap-2 sm:grid-cols-3">
            <a className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#1f7a4d] px-4 text-sm font-semibold text-white hover:opacity-90"
              href={`https://wa.me/?text=${encodeURIComponent(message)}`} target="_blank" rel="noopener noreferrer">
              <MessageCircle className="size-4" aria-hidden /> WhatsApp
            </a>
            {'share' in navigator && <Button variant="secondary" onClick={nativeShare}><Share2 className="size-4" aria-hidden /> Partager</Button>}
            <Button variant="secondary" onClick={copy}><Copy className="size-4" aria-hidden /> {copied ? 'Copié' : 'Copier'}</Button>
          </div>
        </div>
      )}
    </Modal>
  );
}
