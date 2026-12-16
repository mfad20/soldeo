import type { ReactNode } from 'react';
import { Navigate, Outlet, useLocation } from 'react-router';
import { LoadingBlock } from '@/components/ui';
import { useSession } from '@/modules/auth';
import { useMyProfile } from '@/modules/profile';

function FullPageLoader() {
  return <div className="grid min-h-dvh place-items-center"><LoadingBlock /></div>;
}

/** Zone connectée : sans session → connexion ; profil sans prénom → écran de bienvenue. */
export function RequireAuth() {
  const { session, loading } = useSession();
  const location = useLocation();
  const profile = useMyProfile();
  if (loading) return <FullPageLoader />;
  if (!session) return <Navigate to="/connexion" replace state={{ from: location.pathname }} />;
  if (profile.isLoading) return <FullPageLoader />;
  if (profile.data && !profile.data.first_name) return <Navigate to="/bienvenue" replace />;
  return <Outlet />;
}

/** Bienvenue : nécessite une session, pas de prénom exigé. */
export function RequireSession({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  if (loading) return <FullPageLoader />;
  if (!session) return <Navigate to="/connexion" replace />;
  return <>{children}</>;
}

export function RedirectIfAuth({ children }: { children: ReactNode }) {
  const { session, loading } = useSession();
  if (loading) return <FullPageLoader />;
  if (session) return <Navigate to="/app" replace />;
  return <>{children}</>;
}
