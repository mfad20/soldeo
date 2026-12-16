import { useCallback, useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router';
import { Alert, Button, Card, ErrorAlert, Field } from '@/components/ui';
import { OtpInput, PhoneInput } from '@/components/shared';
import { formatPhone, normalizeCiPhone } from '@/lib/phone';
import { isSupabaseConfigured } from '@/services/supabase/client';
import { sendOtp, verifyOtp } from '../api';
import { Captcha, captchaEnabled } from '../Captcha';
import { Logo } from '@/components/layout';

const RESEND_DELAY = 60;

export function LoginPage() {
  const navigate = useNavigate();
  const location = useLocation();
  const from = (location.state as { from?: string } | null)?.from ?? '/app';

  const [step, setStep] = useState<'phone' | 'code'>('phone');
  const [phoneRaw, setPhoneRaw] = useState('');
  const [phoneError, setPhoneError] = useState<string>();
  const [e164, setE164] = useState('');
  const [code, setCode] = useState('');
  const [captchaToken, setCaptchaToken] = useState<string | null>(null);
  const [error, setError] = useState<unknown>(null);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);
  const onToken = useCallback((t: string | null) => setCaptchaToken(t), []);

  useEffect(() => {
    if (cooldown <= 0) return;
    const t = setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => clearTimeout(t);
  }, [cooldown]);

  async function requestCode(e?: React.FormEvent) {
    e?.preventDefault();
    setError(null);
    const parsed = normalizeCiPhone(phoneRaw);
    if (!parsed.ok) { setPhoneError(parsed.error); return; }
    setPhoneError(undefined);
    if (captchaEnabled && !captchaToken) { setPhoneError('Validez d’abord la vérification anti-robot.'); return; }
    setBusy(true);
    try {
      await sendOtp(parsed.e164, captchaToken ?? undefined);
      setE164(parsed.e164);
      setStep('code');
      setCode('');
      setCooldown(RESEND_DELAY);
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  async function confirmCode(e: React.FormEvent) {
    e.preventDefault();
    if (code.length !== 6) return;
    setBusy(true); setError(null);
    try {
      await verifyOtp(e164, code);
      navigate(from, { replace: true });
    } catch (err) {
      setError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="flex min-h-dvh items-center justify-center px-4 py-10">
      <div className="w-full max-w-sm space-y-6">
        <Link to="/" className="mx-auto block w-fit"><Logo /></Link>
        <Card className="space-y-5 p-6">
          {!isSupabaseConfigured && (
            <Alert tone="warning">Application non configurée : renseignez VITE_SUPABASE_URL et VITE_SUPABASE_PUBLISHABLE_KEY.</Alert>
          )}
          {step === 'phone' ? (
            <form onSubmit={requestCode} className="space-y-5" noValidate>
              <div>
                <h1 className="text-xl font-bold">Connexion</h1>
                <p className="mt-1 text-sm text-muted">Recevez un code à 6 chiffres par SMS. Pas de mot de passe.</p>
              </div>
              <Field label="Numéro de téléphone" error={phoneError}>
                {(id, d) => <PhoneInput id={id} describedBy={d} invalid={!!phoneError} value={phoneRaw} onChange={setPhoneRaw} />}
              </Field>
              <Captcha onToken={onToken} />
              <ErrorAlert error={error} />
              <Button type="submit" block size="lg" loading={busy}>Recevoir le code</Button>
            </form>
          ) : (
            <form onSubmit={confirmCode} className="space-y-5" noValidate>
              <div>
                <h1 className="text-xl font-bold">Code de vérification</h1>
                <p className="mt-1 text-sm text-muted">Envoyé au <span className="tabular font-medium text-ink">{formatPhone(e164)}</span>. Il est valable quelques minutes.</p>
              </div>
              <Field label="Code reçu par SMS">
                {(id, d) => <OtpInput id={id} describedBy={d} value={code} onChange={setCode} />}
              </Field>
              <ErrorAlert error={error} />
              <Button type="submit" block size="lg" loading={busy} disabled={code.length !== 6}>Se connecter</Button>
              <div className="flex items-center justify-between text-sm">
                <button type="button" className="font-medium text-brand-700 hover:underline" onClick={() => { setStep('phone'); setError(null); }}>
                  Changer de numéro
                </button>
                <button type="button" className="font-medium text-brand-700 hover:underline disabled:text-muted disabled:no-underline"
                  disabled={cooldown > 0 || busy} onClick={() => requestCode()}>
                  {cooldown > 0 ? `Renvoyer dans ${cooldown} s` : 'Renvoyer le code'}
                </button>
              </div>
            </form>
          )}
        </Card>
        <p className="text-center text-xs text-muted">
          En continuant, vous acceptez les <Link to="/cgu" className="underline">conditions d’utilisation</Link> et
          la <Link to="/confidentialite" className="underline">politique de confidentialité</Link>.
        </p>
      </div>
    </main>
  );
}
