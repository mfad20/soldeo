import { useState } from 'react';
import { Archive, ArchiveRestore, Pencil, UserPlus } from 'lucide-react';
import { Button, Card, EmptyState, ErrorAlert, Field, Input, LoadingBlock, Modal, PageHeader, QueryError, StatusBadge, Textarea } from '@/components/ui';
import { BackLink, PhoneInput, SearchBox } from '@/components/shared';
import { formatPhone, normalizeCiPhone } from '@/lib/phone';
import type { Contact } from '@/types/database';
import { useArchiveContact, useContacts, useSaveContact } from '../hooks';
import { settled } from '@/lib/settled';

function ContactDialog({ contact, open, onOpenChange }: { contact: Contact | null; open: boolean; onOpenChange: (o: boolean) => void }) {
  const save = useSaveContact();
  const [name, setName] = useState(contact?.display_name ?? '');
  const [phone, setPhone] = useState(contact?.phone_e164 ? formatPhone(contact.phone_e164).replace('+225 ', '') : '');
  const [note, setNote] = useState(contact?.note ?? '');
  const [errors, setErrors] = useState<{ name?: string; phone?: string }>({});

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    const next: typeof errors = {};
    if (!name.trim()) next.name = 'Le nom est obligatoire.';
    let e164: string | null = null;
    if (phone.trim()) { const p = normalizeCiPhone(phone); if (p.ok) e164 = p.e164; else next.phone = p.error; }
    setErrors(next);
    if (Object.keys(next).length) return;
    if (!(await settled(save.mutateAsync({ ...(contact ? { id: contact.id } : {}), display_name: name.trim(), phone_e164: e164, note: note.trim() || null }))).ok) return;
    onOpenChange(false);
  }

  return (
    <Modal open={open} onOpenChange={onOpenChange} title={contact ? 'Modifier le contact' : 'Nouveau contact'}
      description="Vos contacts sont privés : personne d’autre ne les voit.">
      <form onSubmit={submit} className="space-y-4" noValidate>
        <Field label="Nom" error={errors.name}>{(id, d) => <Input id={id} aria-describedby={d} value={name} onChange={(e) => setName(e.target.value)} invalid={!!errors.name} />}</Field>
        <Field label="Téléphone (facultatif)" error={errors.phone}>{(id, d) => <PhoneInput id={id} describedBy={d} value={phone} onChange={setPhone} invalid={!!errors.phone} />}</Field>
        <Field label="Note (facultatif)">{(id) => <Textarea id={id} value={note} onChange={(e) => setNote(e.target.value)} maxLength={500} />}</Field>
        <ErrorAlert error={save.error} />
        <Button type="submit" block loading={save.isPending}>Enregistrer</Button>
      </form>
    </Modal>
  );
}

export function ContactsPage() {
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [editing, setEditing] = useState<Contact | null>(null);
  const [open, setOpen] = useState(false);
  const { data, isLoading, error, refetch } = useContacts(showArchived);
  const archive = useArchiveContact();
  const list = (data ?? []).filter((c) => c.display_name.toLowerCase().includes(search.trim().toLowerCase()));

  return (
    <>
      <PageHeader title="Contacts" back={<BackLink to="/app/profil" label="Profil" />}
        actions={<Button onClick={() => { setEditing(null); setOpen(true); }}><UserPlus className="size-4" aria-hidden /> Ajouter</Button>} />
      <div className="mb-4 flex flex-col gap-3 sm:flex-row sm:items-center">
        <div className="flex-1"><SearchBox value={search} onChange={setSearch} placeholder="Rechercher un contact" /></div>
        <label className="inline-flex items-center gap-2 text-sm"><input type="checkbox" className="accent-brand-700" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} /> Afficher les archivés</label>
      </div>
      {isLoading ? <LoadingBlock /> : error ? <QueryError error={error} onRetry={refetch} /> : list.length === 0 ? (
        <EmptyState title="Aucun contact">Les contacts se créent aussi directement depuis le formulaire d’une dette.</EmptyState>
      ) : (
        <Card className="divide-y divide-line p-0 sm:p-0">
          {list.map((c) => (
            <div key={c.id} className="flex items-center gap-3 px-4 py-3">
              <div className="min-w-0 flex-1">
                <p className="truncate font-medium">{c.display_name} {c.archived_at && <StatusBadge>Archivé</StatusBadge>}</p>
                {c.phone_e164 && <p className="tabular text-sm text-muted">{formatPhone(c.phone_e164)}</p>}
              </div>
              <Button size="sm" variant="ghost" aria-label={`Modifier ${c.display_name}`} onClick={() => { setEditing(c); setOpen(true); }}><Pencil className="size-4" aria-hidden /></Button>
              <Button size="sm" variant="ghost" aria-label={c.archived_at ? `Désarchiver ${c.display_name}` : `Archiver ${c.display_name}`}
                onClick={() => archive.mutate({ id: c.id, archived: !c.archived_at })}>
                {c.archived_at ? <ArchiveRestore className="size-4" aria-hidden /> : <Archive className="size-4" aria-hidden />}
              </Button>
            </div>
          ))}
        </Card>
      )}
      {open && <ContactDialog key={editing?.id ?? 'new'} contact={editing} open={open} onOpenChange={setOpen} />}
    </>
  );
}
