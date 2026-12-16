# Connexion par SMS

## État : en attente d'accès

La connexion utilise l'OTP par téléphone de Supabase Auth. L'envoi passe par l'Edge Function
`send-sms-hook` (hook « Send SMS »). **Aucun fournisseur SMS n'est branché** : sans fournisseur,
le hook répond 503 et l'application affiche une erreur. Ce qu'il faut : choisir un fournisseur
couvrant la Côte d'Ivoire (opérateurs Orange, MTN, Moov), obtenir un compte et sa documentation.

## Déjà en place et testé (tests Deno)

- Vérification de la signature Standard Webhooks (`SEND_SMS_HOOK_SECRET`, format `v1,whsec_…`).
- Numéros +225 à 10 chiffres uniquement ; tout autre pays est refusé.
- Code jamais écrit dans les journaux ; numéro masqué (`+22507••••04`).
- Côté application : renvoi possible après 60 secondes ; CAPTCHA Turnstile optionnel
  (`VITE_TURNSTILE_SITE_KEY`, à activer aussi dans Supabase Auth) contre l'abus d'envoi de SMS.

## Développement local

`supabase/config.toml` définit des numéros de test (`[auth.sms.test_otp]`) : 07 00 00 00 01, 02, 03
avec le code **123456**. Aucun SMS n'est envoyé.

## Brancher un fournisseur

Implémenter `SmsSender` (`send-sms-hook/handler.ts`) d'après la documentation du fournisseur, le passer
dans `send-sms-hook/index.ts`, définir ses secrets avec `supabase secrets set`, activer le hook dans
Supabase (Authentication → Hooks → Send SMS, URL de la fonction et secret).
