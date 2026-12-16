import { denoEnv } from '../_shared/env.ts';
import { handler } from './handler.ts';

// Fournisseur SMS : en attente de choix et d'accès (docs/SMS.md). Sans fournisseur, le hook répond 503.
// En développement local, utiliser les codes de test de supabase/config.toml ([auth.sms.test_otp]).
Deno.serve((req) => handler(req, { env: denoEnv, sender: null }));
