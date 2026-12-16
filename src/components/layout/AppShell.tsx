import type { ReactNode } from 'react';
import { NavLink } from 'react-router';
import { Bell, Clock, HandCoins, Home, Sparkles, UserRound, Users } from 'lucide-react';
import { cn } from '@/lib/cn';
import { Logo } from './Logo';

const NAV = [
  { to: '/app', label: 'Accueil', icon: Home, end: true },
  { to: '/app/dettes', label: 'Dettes', icon: HandCoins },
  { to: '/app/groupes', label: 'Groupes', icon: Users },
  { to: '/app/historique', label: 'Historique', icon: Clock },
  { to: '/app/profil', label: 'Profil', icon: UserRound },
];

function NotificationLink({ unread }: { unread: number }) {
  return (
    <NavLink to="/app/notifications" aria-label={unread ? `Notifications, ${unread} non lues` : 'Notifications'}
      className="relative rounded-full p-2 text-ink hover:bg-canvas">
      <Bell className="size-5" aria-hidden />
      {unread > 0 && (
        <span className="absolute right-1 top-1 min-w-4 rounded-full bg-accent-600 px-1 text-center text-[10px] font-bold leading-4 text-white" aria-hidden>
          {unread > 9 ? '9+' : unread}
        </span>
      )}
    </NavLink>
  );
}

/** Coque : barre latérale à partir de 1 024 px, barre de navigation basse sur mobile. */
export function AppShell({ children, unread, banner }: { children: ReactNode; unread: number; banner?: ReactNode }) {
  return (
    <div className="min-h-dvh lg:flex">
      <aside className="sticky top-0 hidden h-dvh w-64 shrink-0 flex-col border-r border-line bg-surface p-4 lg:flex">
        <div className="mb-8 px-2"><Logo /></div>
        <nav aria-label="Navigation principale" className="space-y-1">
          {NAV.map(({ to, label, icon: Icon, end }) => (
            <NavLink key={to} to={to} end={end}
              className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium',
                isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-canvas hover:text-ink')}>
              <Icon className="size-5" aria-hidden /> {label}
            </NavLink>
          ))}
          <NavLink to="/app/notifications"
            className={({ isActive }) => cn('flex items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium',
              isActive ? 'bg-brand-50 text-brand-700' : 'text-muted hover:bg-canvas hover:text-ink')}>
            <Bell className="size-5" aria-hidden /> Notifications
            {unread > 0 && <span className="ml-auto rounded-full bg-accent-600 px-2 text-xs font-bold text-white">{unread}</span>}
          </NavLink>
        </nav>
        <NavLink to="/app/premium" className="mt-auto flex items-center gap-2 rounded-xl bg-brand-50 px-3 py-3 text-sm font-semibold text-brand-700">
          <Sparkles className="size-4" aria-hidden /> Soldeo Premium
        </NavLink>
      </aside>

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="sticky top-0 z-20 flex items-center justify-between border-b border-line bg-surface/95 px-4 py-2 backdrop-blur lg:hidden">
          <Logo />
          <NotificationLink unread={unread} />
        </header>
        {banner}
        <main id="contenu" className="mx-auto w-full max-w-5xl flex-1 px-4 pb-28 pt-5 sm:px-6 lg:pb-10 lg:pt-8">{children}</main>
      </div>

      <nav aria-label="Navigation principale" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-surface safe-bottom lg:hidden">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink key={to} to={to} end={end}
            className={({ isActive }) => cn('flex flex-col items-center gap-0.5 pt-2 text-[11px] font-medium',
              isActive ? 'text-brand-700' : 'text-muted')}>
            <Icon className="size-5" aria-hidden /> {label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
