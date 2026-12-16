import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Users } from 'lucide-react';
import { Alert, Button, Card, ErrorAlert, LoadingBlock } from '@/components/ui';
import { Logo } from '@/components/layout';
import { rpc } from '@/services/supabase/client';
import { clearPendingInvite, readPendingInvite, savePendingInvite } from '@/lib/pendingInvite';
import { formatDateTime } from '@/lib/dates';
import { useSession } from '@/modules/auth';

interface Preview { status: 'valid' | 'invalid' | 'expired' | 'revoked' | 'used'; group_name?: string; inviter_first_name?: string; member_count?: number; claim_display_name?: string | null; already_member?: boolean; expires_at?: string }

const STATUS_MESSAGES: Record<Exclude<Preview['status'], 'valid'>, string> = {
  invalid: 'Ce lien d’invitation n’est pas valide.',
  expired: 'Ce lien d’invitation a expiré. Demandez-en un nouveau à la personne qui vous a invité.',
  revoked: 'Ce lien d’invitation a été révoqué.',
  used: 'Ce lien d’invitation a déjà été utilisé. Chaque lien ne sert qu’une fois : demandez-en un nouveau.',
};

/**
 * Ouvrir le lien n'ajoute jamais au groupe (robots d'aperçu WhatsApp) : seule une acceptation
 * explicite, une fois connecté, le fait. Le jeton est retiré de l'URL dès la lecture.
 */
export function InvitePage() {
  const { token: urlToken } = useParams();
  const navigate = useNavigate();
  const { session, loading } = useSession();
  const [token, setToken] = useState<string | null>(() => urlToken ?? readPendingInvite());

  useEffect(() => {
    if (urlToken) {
      savePendingInvite(urlToken);
      setToken(urlToken);
      navigate('/invite', { replace: true });
    }
  }, [urlToken, navigate]);

  const preview = useQuery({
    queryKey: ['invitation-preview', token],
    queryFn: () => rpc<Preview>('get_invitation_preview', { p_token: token }),
    enabled: !!session && !!token, retry: false, staleTime: 0,
  });
  const accept = useMutation({
    mutationFn: () => rpc<{ group_id: string }>('accept_invitation', { p_token: token }),
    onSuccess: (r) => { clearPendingInvite(); navigate(`/app/groupes/${r.group_id}`, { replace: true }); },
  });
  const decline = useMutation({
    mutationFn: () => rpc<void>('decline_invitation', { p_token: token }),
    onSuccess: () => { clearPendingInvite(); navigate('/app', { replace: true }); },
  });

  let body: React.ReactNode;
  if (loading) body = <LoadingBlock />;
  else if (!token) body = <Alert tone="warning">Aucune invitation en cours.</Alert>;
  else if (!session) {
    body = (
      <div className="space-y-4 text-center">
        <p className="text-lg font-semibold">Vous avez été invité à rejoindre un groupe sur Soldeo.</p>
        <p className="text-sm text-muted">Connectez-vous avec votre numéro pour voir l’invitation et y répondre.</p>
        <Link to="/connexion" state={{ from: '/invite' }} className="inline-flex h-12 w-full items-center justify-center rounded-xl bg-brand-700 px-5 font-semibold text-white hover:bg-brand-600">
          Se connecter
        </Link>
      </div>
    );
  } else if (preview.isLoading) body = <LoadingBlock />;
  else if (preview.error) body = <ErrorAlert error={preview.error} />;
  else if (preview.data && preview.data.status !== 'valid') {
    body = <div className="space-y-4"><Alert tone="warning">{STATUS_MESSAGES[preview.data.status]}</Alert>
      <Link to="/app" onClick={clearPendingInvite} className="block text-center font-semibold text-brand-700">Aller à l’accueil</Link></div>;
  } else if (preview.data) {
    const p = preview.data;
    body = (
      <div className="space-y-5">
        <div className="text-center">
          <span className="mx-auto mb-3 grid size-14 place-items-center rounded-full bg-brand-50 text-brand-700" aria-hidden><Users className="size-7" /></span>
          <p className="text-sm text-muted">{p.inviter_first_name} vous invite à rejoindre</p>
          <h1 className="text-2xl font-bold">{p.group_name}</h1>
          <p className="mt-1 text-sm text-muted">{p.member_count} membre{(p.member_count ?? 0) > 1 ? 's' : ''} · lien valable jusqu’au {formatDateTime(p.expires_at)}</p>
        </div>
        {p.claim_display_name && <Alert tone="info">Vous rejoindrez le groupe en tant que « {p.claim_display_name} », avec son historique.</Alert>}
        {p.already_member ? (
          <Alert tone="info">Vous êtes déjà membre de ce groupe.</Alert>
        ) : (
          <>
            <ErrorAlert error={accept.error ?? decline.error} />
            <div className="grid gap-2 sm:grid-cols-2">
              <Button variant="secondary" loading={decline.isPending} onClick={() => decline.mutate()}>Refuser</Button>
              <Button loading={accept.isPending} onClick={() => accept.mutate()}>Rejoindre le groupe</Button>
            </div>
          </>
        )}
      </div>
    );
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-md space-y-6">
        <Link to="/" className="mx-auto block w-fit"><Logo /></Link>
        <Card className="p-6">{body}</Card>
      </div>
    </main>
  );
}
