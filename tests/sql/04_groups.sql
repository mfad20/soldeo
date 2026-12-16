-- Groupes, membres non inscrits, invitations par lien (D1, D7), scénario 11.
begin;
set search_path = public, tap, extensions;
select no_plan();

select tests.create_user('2250701000011', 'Awa') as awa \gset
select tests.create_user('2250701000012', 'Yao') as yao \gset
select tests.create_user('2250701000013', 'Koffi') as koffi \gset
select tests.create_user('2250701000014', 'Intrus') as intrus \gset

select tests.as_user(:'awa');
select (create_group('Coloc Cocody', 'XOF', 'group-key-0001')).id as g \gset
select is((select role::text from group_members where group_id = :'g'), 'admin', 'Le créateur est administrateur');
select is((create_group('Coloc Cocody', 'XOF', 'group-key-0001')).id, :'g'::uuid, 'Création idempotente');
select (add_placeholder_member(:'g', 'Fatou')).id as fatou \gset
select is((select count(*)::int from group_members where group_id = :'g'), 2, 'Membre non inscrit ajouté');

-- Invitation simple et invitation de rattachement.
select create_invitation(:'g') ->> 'token' as tok_yao \gset
select create_invitation(:'g', :'fatou') ->> 'token' as tok_fatou \gset
select is(length(:'tok_yao'), 64, 'Jeton de 256 bits (hex)');
select is((select count(*)::int from group_invitations where group_id = :'g'), 2, 'L''admin voit ses invitations');
select tests.as_postgres();
select ok((select token_hash = digest(convert_to(:'tok_yao', 'UTF8'), 'sha256') from group_invitations
            where id = (select id from group_invitations order by created_at limit 1)) is not null, 'Seul le hachage est stocké');
select is((select count(*)::int from group_invitations where token_hash = convert_to(:'tok_yao', 'UTF8')), 0, 'Jeton en clair absent');

-- Scénario 11 : un invité non membre ne lit rien avant d'accepter.
select tests.as_user(:'yao');
select is((select count(*)::int from expense_groups), 0, 'Avant acceptation : aucun groupe lisible');
select is((get_invitation_preview(:'tok_yao') ->> 'status'), 'valid', 'Aperçu valide');
select is((get_invitation_preview(:'tok_yao') ->> 'group_name'), 'Coloc Cocody', 'Aperçu : nom du groupe');
select is((get_invitation_preview(:'tok_yao') ->> 'member_count')::int, 2, 'Aperçu : nombre de membres');
select ok(not (get_invitation_preview(:'tok_yao') ? 'expenses'), 'Aperçu sans donnée financière');
select is((get_invitation_preview(repeat('a', 64)) ->> 'status'), 'invalid', 'Jeton inconnu : invalide, sans détail');
select ok((get_invitation_preview(repeat('a', 64)) ->> 'group_name') is null, 'Jeton inconnu : aucun nom de groupe');
select is((select count(*)::int from group_members), 0, 'L''aperçu n''ajoute personne');

select is((accept_invitation(:'tok_yao') ->> 'group_id')::uuid, :'g'::uuid, 'Yao accepte');
select is((select count(*)::int from group_members where group_id = :'g'), 3, 'Yao voit les 3 membres');
select is((get_invitation_preview(:'tok_yao') ->> 'status'), 'used', 'Lien consommé');
select tests.as_postgres();

-- Lien à usage unique (D7).
select tests.as_user(:'koffi');
select throws_ok(format($$ select accept_invitation(%L) $$, :'tok_yao'), 'P0001', 'SOLDEO_INVITATION_USED', 'Lien réutilisé refusé');

-- Rattachement d'un membre non inscrit.
select is((get_invitation_preview(:'tok_fatou') ->> 'claim_display_name'), 'Fatou', 'L''aperçu indique le membre à rattacher');
select is((accept_invitation(:'tok_fatou') ->> 'member_id')::uuid, :'fatou'::uuid, 'Koffi rattaché au membre Fatou');
select tests.as_postgres();
select is((select user_id from group_members where id = :'fatou'), :'koffi'::uuid, 'Le membre est lié au compte');

-- Révocation et expiration.
select tests.as_user(:'awa');
select (create_invitation(:'g')) as inv \gset
select revoke_invitation((:'inv'::jsonb ->> 'invitation_id')::uuid);
select create_invitation(:'g') ->> 'token' as tok_exp \gset
select tests.as_postgres();
update group_invitations set expires_at = now() - interval '1 minute' where token_hash = digest(convert_to(:'tok_exp', 'UTF8'), 'sha256');
select tests.as_user(:'intrus');
select throws_ok(format($$ select accept_invitation(%L) $$, :'inv'::jsonb ->> 'token'), 'P0001', 'SOLDEO_INVITATION_REVOKED', 'Lien révoqué refusé');
select throws_ok(format($$ select accept_invitation(%L) $$, :'tok_exp'), 'P0001', 'SOLDEO_INVITATION_EXPIRED', 'Lien expiré refusé');
select throws_ok($$ select accept_invitation('pas-un-jeton') $$, 'P0001', 'SOLDEO_INVITATION_INVALID', 'Jeton malformé refusé');

-- Scénario 11 : l'utilisateur extérieur n'a aucun accès.
select is((select count(*)::int from expense_groups), 0, 'Extérieur : aucun groupe');
select is((select count(*)::int from group_members), 0, 'Extérieur : aucun membre');
select is((select count(*)::int from group_invitations), 0, 'Extérieur : aucune invitation');
select throws_ok(format($$ select create_invitation(%L) $$, :'g'), 'P0001', 'SOLDEO_GROUP_NOT_FOUND', 'Extérieur : pas d''invitation');
select throws_ok(format($$ select add_placeholder_member(%L, 'X') $$, :'g'), 'P0001', 'SOLDEO_GROUP_NOT_FOUND', 'Extérieur : pas d''ajout');
select throws_ok(format($$ select * from get_group_balances(%L) $$, :'g'), 'P0001', 'SOLDEO_GROUP_NOT_FOUND', 'Extérieur : pas de soldes');
select tests.as_postgres();

-- Un membre simple n'administre pas.
select tests.as_user(:'yao');
select throws_ok(format($$ select create_invitation(%L) $$, :'g'), 'P0001', 'SOLDEO_ADMIN_REQUIRED', 'Membre : pas d''invitation');
select is((select count(*)::int from group_invitations), 0, 'Membre : invitations non lisibles');
select throws_ok(format($$ select accept_invitation(%L) $$, :'tok_exp'), 'P0001', 'SOLDEO_INVITATION_EXPIRED', 'Déjà membre et lien expiré');
select tests.as_postgres();

-- Rôles : jamais zéro administrateur.
select tests.as_user(:'awa');
select throws_ok(format($$ select set_member_role(%L, 'member') $$, (select id from group_members where user_id = :'awa')),
                 'P0001', 'SOLDEO_GROUP_NEEDS_ADMIN', 'Le dernier admin ne peut pas se rétrograder');
select lives_ok(format($$ select set_member_role(%L, 'admin') $$, (select id from group_members where user_id = :'yao')), 'Yao promu');
select is((leave_group(:'g')).status::text, 'left', 'Awa quitte le groupe (solde nul)');
select is((select count(*)::int from expense_groups), 0, 'Un ancien membre ne voit plus le groupe');
select tests.as_postgres();

-- Limite gratuite : 3 groupes actifs.
select tests.as_user(:'intrus');
select count(create_group('G' || g, 'XOF', 'glimit-key-' || g)) from generate_series(1, 3) g;
select throws_ok($$ select create_group('G4', 'XOF', 'glimit-key-4') $$, 'P0001', 'SOLDEO_PLAN_LIMIT_GROUPS', '4e groupe refusé en gratuit');
select tests.as_postgres();

set constraints all immediate;
select pass('Contraintes différées respectées');
select * from finish();
rollback;
