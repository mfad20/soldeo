-- Données de développement local uniquement (supabase start / supabase db reset).
-- Les données de référence (devises, pays, catégories, offres) sont dans les migrations,
-- car `supabase db push` n'exécute pas ce fichier (DT-01).
--
-- Comptes de test : se connecter avec 07 00 00 00 01 (ou 02, 03) et le code 123456
-- (voir [auth.sms.test_otp] dans config.toml). Le profil est créé à la première connexion.
select 1;
