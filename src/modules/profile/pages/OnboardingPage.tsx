import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { useNavigate } from 'react-router';
import { Button, Card, ErrorAlert, Field, Input } from '@/components/ui';
import { Logo } from '@/components/layout';
import { profileSchema, type ProfileForm } from '../schemas';
import { useUpdateProfile } from '../hooks';
import { readPendingInvite } from '@/lib/pendingInvite';
import { settled } from '@/lib/settled';

export function OnboardingPage() {
  const navigate = useNavigate();
  const update = useUpdateProfile();
  const { register, handleSubmit, formState: { errors } } = useForm<ProfileForm>({
    resolver: zodResolver(profileSchema), defaultValues: { first_name: '', last_name: '' },
  });

  const onSubmit = handleSubmit(async (v) => {
    if (!(await settled(update.mutateAsync({ first_name: v.first_name, last_name: v.last_name || null }))).ok) return;
    navigate(readPendingInvite() ? '/invite' : '/app', { replace: true });
  });

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <div className="mx-auto w-fit"><Logo /></div>
        <Card className="p-6">
          <form onSubmit={onSubmit} className="space-y-5" noValidate>
            <div>
              <h1 className="text-xl font-bold">Bienvenue sur Soldeo</h1>
              <p className="mt-1 text-sm text-muted">Votre prénom s’affichera auprès des membres de vos groupes. Votre numéro reste privé.</p>
            </div>
            <Field label="Prénom" error={errors.first_name?.message}>
              {(id, d) => <Input id={id} aria-describedby={d} autoComplete="given-name" invalid={!!errors.first_name} {...register('first_name')} />}
            </Field>
            <Field label="Nom (facultatif)" error={errors.last_name?.message}>
              {(id, d) => <Input id={id} aria-describedby={d} autoComplete="family-name" {...register('last_name')} />}
            </Field>
            <ErrorAlert error={update.error} />
            <Button type="submit" block size="lg" loading={update.isPending}>Continuer</Button>
          </form>
        </Card>
      </div>
    </main>
  );
}
