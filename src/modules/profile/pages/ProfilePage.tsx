import { useEffect, useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { Link, useNavigate } from 'react-router';
import { LogOut, ShieldCheck, Sparkles, Trash2, Users } from 'lucide-react';
import { Alert, Button, Card, CardTitle, ErrorAlert, Field, Input, Modal, PageHeader } from '@/components/ui';
import { OtpInput, PhoneInput } from '@/components/shared';
import { formatPhone, normalizeCiPhone } from '@/lib/phone';
import { formatDate } from '@/lib/dates';
import { signOut } from '@/modules/auth';
import { PushToggle } from '@/modules/notifications';
import { profileSchema, type ProfileForm } from '../schemas';
import { useEntitlements, useMyProfile, usePreferences, useUpdatePreferences, useUpdateProfile } from '../hooks';
import { confirmPhoneChange, deleteMyAccount, requestPhoneChange } from '../api';
import { settled } from '@/lib/settled';

function IdentityCard() {
  const { data: profile } = useMyProfile();
  const update = useUpdateProfile();
  const [saved, setSaved] = useState(false);
  const { register, handleSubmit, reset, formState: { errors, isDirty } } = useForm<ProfileForm>({ resolver: zodResolver(profileSchema) });
  useEffect(() => { if (profile) reset({ first_name: profile.first_name ?? '', last_name: profile.last_name ?? '' }); }, [profile, reset]);

  const onSubmit = handleSubmit(async (v) => {
    setSaved(false);
    if (!(await settled(update.mutateAsync({ first_name: v.first_name, last_name: v.last_name || null }))).ok) return;
    setSaved(true);
  });

  return (
    <Card>
      <CardTitle className="mb-4">Identité</CardTitle>
      <form onSubmit={onSubmit} className="grid gap-4 sm:grid-cols-2" noValidate>
        <Field label="Prénom" error={errors.first_name?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} invalid={!!errors.first_name} {...register('first_name')} />}
        </Field>
        <Field label="Nom" error={errors.last_name?.message}>
          {(id, d) => <Input id={id} aria-describedby={d} {...register('last_name')} />}
        </Field>
        <div className="flex items-center gap-3 sm:col-span-2">
          <Button type="submit" loading={update.isPending} disabled={!isDirty}>Enregistrer</Button>
          {saved && !isDirty && <span role="status" className="text-sm text-positive">Enregistré.</span>}
        </div>
        <ErrorAlert error={update.error} className="sm:col-span-2" />
      </form>
    </Card>
  );
}

function PhoneCard() {
  const { data: profile, refetch } = useMyProfile();
  const [open, setOpen] = useState(false);
  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [raw, setRaw] = useState('');
  const [e164, setE164] = useState('');
  const [code, setCode] = useState('');
  const [fieldError, setFieldError] = useState<string>();
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function submitPhone(e: React.FormEvent) {
    e.preventDefault();
    const p = normalizeCiPhone(raw);
    if (!p.ok) { setFieldError(p.error); return; }
    if (p.e164 === profile?.phone_e164) { setFieldError('C’est déjà votre numéro.'); return; }
    setFieldError(undefined); setBusy(true); setError(null);
    try { await requestPhoneChange(p.e164); setE164(p.e164); setStep('code'); } catch (err) { setError(err); } finally { setBusy(false); }
  }
  async function submitCode(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setError(null);
    try { await confirmPhoneChange(e164, code); await refetch(); setOpen(false); } catch (err) { setError(err); } finally { setBusy(false); }
  }

  return (
    <Card>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <CardTitle>Numéro de téléphone</CardTitle>
          <p className="tabular mt-1 text-sm text-muted">{formatPhone(profile?.phone_e164)} · visible par vous seul</p>
        </div>
        <Button variant="secondary" onClick={() => { setOpen(true); setStep('phone'); setRaw(''); setCode(''); setError(null); }}>Changer</Button>
      </div>
      <Modal open={open} onOpenChange={setOpen} title="Changer de numéro" description="Un code est envoyé au nouveau numéro pour vérifier qu’il vous appartient.">
        {step === 'phone' ? (
          <form onSubmit={submitPhone} className="space-y-4" noValidate>
            <Field label="Nouveau numéro" error={fieldError}>
              {(id, d) => <PhoneInput id={id} describedBy={d} invalid={!!fieldError} value={raw} onChange={setRaw} />}
            </Field>
            <ErrorAlert error={error} />
            <Button type="submit" block loading={busy}>Recevoir le code</Button>
          </form>
        ) : (
          <form onSubmit={submitCode} className="space-y-4" noValidate>
            <Field label={`Code envoyé au ${formatPhone(e164)}`}>
              {(id, d) => <OtpInput id={id} describedBy={d} value={code} onChange={setCode} />}
            </Field>
            <ErrorAlert error={error} />
            <Button type="submit" block loading={busy} disabled={code.length !== 6}>Confirmer le changement</Button>
          </form>
        )}
      </Modal>
    </Card>
  );
}

const REMINDER_CHOICES = [7, 3, 1, 0];

function NotificationsCard() {
  const { data: prefs } = usePreferences();
  const update = useUpdatePreferences();
  if (!prefs) return null;
  const toggleDay = (d: number) => {
    const days = prefs.reminder_days_before.includes(d) ? prefs.reminder_days_before.filter((x) => x !== d) : [...prefs.reminder_days_before, d];
    update.mutate({ reminder_days_before: days.sort((a, b) => b - a) });
  };
  return (
    <Card className="space-y-4">
      <CardTitle>Notifications</CardTitle>
      <label className="flex items-center justify-between gap-4">
        <span className="text-sm">Rappels d’échéance de mes dettes</span>
        <input type="checkbox" className="size-5 accent-brand-700" checked={prefs.due_reminders}
          onChange={(e) => update.mutate({ due_reminders: e.target.checked })} />
      </label>
      {prefs.due_reminders && (
        <fieldset>
          <legend className="mb-2 text-sm text-muted">Me prévenir</legend>
          <div className="flex flex-wrap gap-2">
            {REMINDER_CHOICES.map((d) => (
              <label key={d} className="inline-flex cursor-pointer items-center gap-2 rounded-full border border-line px-3 py-1.5 text-sm has-[:checked]:border-brand-600 has-[:checked]:bg-brand-50">
                <input type="checkbox" className="accent-brand-700" checked={prefs.reminder_days_before.includes(d)} onChange={() => toggleDay(d)} />
                {d === 0 ? 'Le jour même' : `${d} jour${d > 1 ? 's' : ''} avant`}
              </label>
            ))}
          </div>
        </fieldset>
      )}
      <label className="flex items-center justify-between gap-4">
        <span className="text-sm">Activité de mes groupes (nouvelles dépenses, modifications)</span>
        <input type="checkbox" className="size-5 accent-brand-700" checked={prefs.group_activity}
          onChange={(e) => update.mutate({ group_activity: e.target.checked })} />
      </label>
      <PushToggle enabled={prefs.web_push} onChange={(v) => update.mutate({ web_push: v })} />
      <ErrorAlert error={update.error} />
    </Card>
  );
}

function PlanCard() {
  const { data: ent } = useEntitlements();
  if (!ent) return null;
  return (
    <Card className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <CardTitle>Offre {ent.plan_name}</CardTitle>
        <p className="mt-1 text-sm text-muted">
          {ent.is_premium ? `Premium jusqu’au ${formatDate(ent.premium_until)}` :
            `${ent.usage.active_debts}/${ent.limits.active_debts} dettes actives · ${ent.usage.active_groups}/${ent.limits.active_groups} groupes actifs`}
        </p>
      </div>
      <Link to="/app/premium" className="inline-flex items-center gap-2 text-sm font-semibold text-brand-700 hover:underline">
        <Sparkles className="size-4" aria-hidden /> {ent.is_premium ? 'Gérer' : 'Passer au Premium'}
      </Link>
    </Card>
  );
}

function SecurityCard() {
  const navigate = useNavigate();
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [typed, setTyped] = useState('');
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);

  async function doDelete() {
    setBusy(true); setError(null);
    try { await deleteMyAccount(); navigate('/', { replace: true }); } catch (err) { setError(err); } finally { setBusy(false); }
  }

  return (
    <Card className="space-y-3">
      <CardTitle>Sécurité et compte</CardTitle>
      <div className="flex flex-wrap gap-2">
        <Button variant="secondary" onClick={() => signOut('local')}><LogOut className="size-4" aria-hidden /> Se déconnecter</Button>
        <Button variant="secondary" onClick={() => signOut('global')}><ShieldCheck className="size-4" aria-hidden /> Déconnecter tous mes appareils</Button>
        <Link to="/app/contacts" className="inline-flex h-11 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-semibold hover:bg-canvas">
          <Users className="size-4" aria-hidden /> Mes contacts
        </Link>
      </div>
      <div className="border-t border-line pt-3">
        <Button variant="ghost" className="text-negative hover:bg-negative-bg" onClick={() => setConfirmDelete(true)}>
          <Trash2 className="size-4" aria-hidden /> Supprimer mon compte
        </Button>
      </div>
      <Modal open={confirmDelete} onOpenChange={setConfirmDelete} title="Supprimer mon compte"
        description="Vos dettes personnelles et vos contacts seront effacés. Dans vos groupes, vous apparaîtrez comme « Membre supprimé » pour que les soldes des autres restent justes.">
        <div className="space-y-4">
          <Alert tone="warning">Pensez à exporter vos données avant. Cette action est définitive.</Alert>
          <Field label="Tapez SUPPRIMER pour confirmer">
            {(id) => <Input id={id} value={typed} onChange={(e) => setTyped(e.target.value)} autoComplete="off" />}
          </Field>
          <ErrorAlert error={error} />
          <div className="flex justify-end gap-2">
            <Button variant="secondary" onClick={() => setConfirmDelete(false)}>Annuler</Button>
            <Button variant="danger" disabled={typed !== 'SUPPRIMER'} loading={busy} onClick={doDelete}>Supprimer définitivement</Button>
          </div>
        </div>
      </Modal>
    </Card>
  );
}

export function ProfilePage() {
  return (
    <>
      <PageHeader title="Profil" />
      <div className="space-y-4">
        <PlanCard />
        <IdentityCard />
        <PhoneCard />
        <NotificationsCard />
        <SecurityCard />
      </div>
    </>
  );
}
