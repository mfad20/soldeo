import type { ReactNode } from 'react';
import { Link } from 'react-router';
import { Logo } from '@/components/layout';

export function PublicLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col bg-canvas">
      <header className="mx-auto flex w-full max-w-5xl items-center justify-between px-4 py-4">
        <Link to="/" aria-label="Accueil Soldeo"><Logo /></Link>
        <nav className="flex items-center gap-4 text-sm font-medium">
          <Link to="/tarifs" className="text-muted hover:text-ink">Tarifs</Link>
          <Link to="/connexion" className="rounded-full bg-brand-700 px-4 py-2 text-white hover:bg-brand-800">Se connecter</Link>
        </nav>
      </header>
      <main className="mx-auto w-full max-w-5xl flex-1 px-4 pb-12">{children}</main>
      <footer className="border-t border-line bg-surface">
        <div className="mx-auto flex max-w-5xl flex-wrap gap-4 px-4 py-6 text-xs text-muted">
          <span>© {new Date().getFullYear()} Soldeo</span>
          <Link to="/cgu" className="hover:text-ink">Conditions d’utilisation</Link>
          <Link to="/confidentialite" className="hover:text-ink">Confidentialité</Link>
        </div>
      </footer>
    </div>
  );
}
