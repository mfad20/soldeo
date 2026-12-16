import { Link } from 'react-router';

export function NotFoundPage() {
  return (
    <div className="grid min-h-dvh place-items-center px-4 text-center">
      <div>
        <p className="font-display text-5xl font-bold text-brand-700">404</p>
        <h1 className="mt-2 text-xl font-semibold">Page introuvable</h1>
        <Link to="/" className="mt-4 inline-block font-semibold text-brand-700 underline">Retour à l’accueil</Link>
      </div>
    </div>
  );
}
