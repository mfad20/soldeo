import { Link } from 'react-router';
import { HandCoins, ShieldCheck, Smartphone, Users } from 'lucide-react';
import { Card } from '@/components/ui';
import { PublicLayout } from '../components/PublicLayout';

const FEATURES = [
  { icon: HandCoins, title: 'Vos prêts et emprunts', text: 'Notez qui vous doit quoi, suivez chaque remboursement et recevez un rappel avant l’échéance.' },
  { icon: Users, title: 'Dépenses de groupe', text: 'Tontine, colocation, voyage : chacun voit ce qu’il a payé et ce qu’il doit, au franc près.' },
  { icon: ShieldCheck, title: 'Des comptes justes', text: 'Les soldes sont recalculés à chaque fois, jamais modifiés à la main. Un règlement compte quand le bénéficiaire le confirme.' },
  { icon: Smartphone, title: 'Sur votre téléphone', text: 'Connexion par SMS, sans mot de passe. Installez Soldeo sur l’écran d’accueil.' },
];

export function LandingPage() {
  return (
    <PublicLayout>
      <section className="py-10 text-center md:py-16">
        <h1 className="mx-auto max-w-2xl font-display text-3xl font-bold tracking-tight md:text-5xl">Les bons comptes font les bons amis.</h1>
        <p className="mx-auto mt-4 max-w-xl text-muted md:text-lg">Soldeo suit vos dettes personnelles et les dépenses partagées de vos groupes, en FCFA.</p>
        <div className="mt-8 flex justify-center gap-3">
          <Link to="/connexion" className="rounded-full bg-brand-700 px-6 py-3 font-semibold text-white hover:bg-brand-800">Commencer gratuitement</Link>
          <Link to="/tarifs" className="rounded-full border border-line bg-surface px-6 py-3 font-semibold hover:bg-canvas">Voir les tarifs</Link>
        </div>
      </section>
      <section className="grid gap-4 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <Card key={title}>
            <Icon className="size-7 text-brand-700" aria-hidden />
            <h2 className="mt-3 font-display text-lg font-semibold">{title}</h2>
            <p className="mt-1 text-sm text-muted">{text}</p>
          </Card>
        ))}
      </section>
      <p className="mt-8 text-center text-xs text-muted">Soldeo n’est ni une banque ni un moyen de paiement entre particuliers : l’application enregistre ce que vous déclarez.</p>
    </PublicLayout>
  );
}
