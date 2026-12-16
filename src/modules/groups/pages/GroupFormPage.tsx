import { useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router';
import { Alert, Button, Card, ErrorAlert, Field, Input, LoadingBlock, PageHeader, Select, Textarea } from '@/components/ui';
import { BackLink } from '@/components/shared';
import { useIdempotencyKey } from '@/lib/idempotency';
import { toAppError } from '@/lib/errors';
import { useArchiveGroup, useCreateGroup, useGroup, useMyMembership, useUpdateGroup } from '../hooks';
import { settled } from '@/lib/settled';

export function GroupFormPage() {
  const { id } = useParams();
  const editing = !!id;
  const navigate = useNavigate();
  const [key] = useIdempotencyKey();
  const { data: group, isLoading } = useGroup(id);
  const { isAdmin } = useMyMembership(id);
  const create = useCreateGroup();
  const update = useUpdateGroup();
  const archive = useArchiveGroup();
  const mutation = editing ? update : create;
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [currency, setCurrency] = useState('XOF');
  const [nameError, setNameError] = useState<string>();

  useEffect(() => { if (group) { setName(group.name); setDescription(group.description ?? ''); setCurrency(group.currency); } }, [group]);

  if (editing && isLoading) return <LoadingBlock />;
  if (editing && !isAdmin) return <Alert tone="warning">Seul un administrateur peut modifier le groupe.</Alert>;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!name.trim()) { setNameError('Le nom est obligatoire.'); return; }
    setNameError(undefined);
    if (editing && group) {
      if (!(await settled(update.mutateAsync({ id: group.id, name: name.trim(), description: description.trim() || null, currency: currency !== group.currency ? currency : null }))).ok) return;
      navigate(`/app/groupes/${group.id}`, { replace: true });
    } else {
      const gResult = await settled(create.mutateAsync({ name: name.trim(), currency, description: description.trim() || null, idempotencyKey: key }));
      if (!gResult.ok) return;
      const g = gResult.value;
      navigate(`/app/groupes/${g.id}?tab=membres`, { replace: true });
    }
  }

  const limitReached = toAppError(mutation.error).code === 'SOLDEO_PLAN_LIMIT_GROUPS';
  return (
    <>
      <PageHeader title={editing ? 'Paramètres du groupe' : 'Nouveau groupe'}
        back={<BackLink to={editing ? `/app/groupes/${id}` : '/app/groupes'} label={editing ? 'Retour au groupe' : 'Groupes'} />} />
      <Card className="max-w-xl">
        <form onSubmit={submit} className="space-y-5" noValidate>
          <Field label="Nom du groupe" error={nameError}>
            {(fid, d) => <Input id={fid} aria-describedby={d} invalid={!!nameError} value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Ex. Coloc Cocody, Voyage Assinie" />}
          </Field>
          <Field label="Description (facultatif)">{(fid) => <Textarea id={fid} value={description} onChange={(e) => setDescription(e.target.value)} maxLength={500} />}</Field>
          <Field label="Devise" hint="Toutes les dépenses du groupe seront dans cette devise. Elle ne pourra plus changer après la première dépense.">
            {(fid, d) => <Select id={fid} aria-describedby={d} value={currency} onChange={(e) => setCurrency(e.target.value)}>
              <option value="XOF">Franc CFA BCEAO (XOF)</option>
              <option value="XAF">Franc CFA BEAC (XAF)</option>
            </Select>}
          </Field>
          <ErrorAlert error={mutation.error} />
          {limitReached && <Link to="/app/premium" className="block text-sm font-semibold text-brand-700 hover:underline">Découvrir le Premium →</Link>}
          <Button type="submit" block loading={mutation.isPending}>{editing ? 'Enregistrer' : 'Créer le groupe'}</Button>
        </form>
      </Card>
      {editing && group && !group.archived_at && (
        <Card className="mt-4 max-w-xl space-y-2">
          <p className="text-sm text-muted">Archiver le groupe le rend lecture seule. Tous les soldes doivent être à zéro.</p>
          <ErrorAlert error={archive.error} />
          <Button variant="secondary" loading={archive.isPending} onClick={async () => { if (!(await settled(archive.mutateAsync(group.id))).ok) return; navigate(`/app/groupes/${group.id}`); }}>Archiver le groupe</Button>
        </Card>
      )}
    </>
  );
}
