import { Alert, Card } from '@/components/ui';
import { PublicLayout } from '../components/PublicLayout';

const DRAFT = (
  <Alert tone="warning" className="mb-4">Brouillon — à valider par un juriste avant toute mise en production. Ce texte n’a aucune valeur contractuelle en l’état.</Alert>
);

export function TermsPage() {
  return (
    <PublicLayout>
      <Card className="prose-sm max-w-none space-y-3">
        {DRAFT}
        <h1 className="font-display text-2xl font-bold">Conditions générales d’utilisation</h1>
        <h2 className="font-semibold">1. Objet</h2>
        <p>Soldeo permet d’enregistrer des dettes personnelles et des dépenses partagées. Soldeo n’est pas un établissement de paiement : aucun transfert d’argent entre utilisateurs ne passe par l’application.</p>
        <h2 className="font-semibold">2. Compte</h2>
        <p>Le compte est lié à un numéro de téléphone ivoirien vérifié par SMS. L’utilisateur est responsable des informations qu’il saisit sur lui-même et sur les tiers.</p>
        <h2 className="font-semibold">3. Données saisies</h2>
        <p>Les montants enregistrés sont déclaratifs. Un règlement de groupe n’est pris en compte qu’après confirmation par son bénéficiaire.</p>
        <h2 className="font-semibold">4. Offre Premium</h2>
        <p>L’offre Premium est payée par Mobile Money pour une durée fixe, sans renouvellement automatique. Elle prend effet à la confirmation du paiement par le prestataire.</p>
        <h2 className="font-semibold">5. Résiliation</h2>
        <p>L’utilisateur peut supprimer son compte à tout moment depuis son profil.</p>
      </Card>
    </PublicLayout>
  );
}

export function PrivacyPage() {
  return (
    <PublicLayout>
      <Card className="max-w-none space-y-3">
        {DRAFT}
        <h1 className="font-display text-2xl font-bold">Politique de confidentialité</h1>
        <h2 className="font-semibold">Données collectées</h2>
        <p>Numéro de téléphone, prénom et nom, contacts et opérations que vous saisissez, historique de paiements Premium (référence, montant, statut). Aucune donnée de carte ni code Mobile Money n’est collecté par Soldeo.</p>
        <h2 className="font-semibold">Finalités</h2>
        <p>Fournir le service, envoyer les codes de connexion et les rappels que vous avez activés, prévenir la fraude.</p>
        <h2 className="font-semibold">Partage</h2>
        <p>Les membres d’un groupe voient les dépenses et soldes de ce groupe. Prestataires techniques : hébergement de la base de données, envoi de SMS, prestataire de paiement.</p>
        <h2 className="font-semibold">Vos droits</h2>
        <p>Accès, rectification, suppression (depuis le profil). Conformément à la loi ivoirienne n° 2013-450 relative à la protection des données à caractère personnel — formalités ARTCI à confirmer par un juriste.</p>
      </Card>
    </PublicLayout>
  );
}
