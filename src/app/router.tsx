import { lazy, Suspense, type ComponentType, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router';
import { LoadingBlock } from '@/components/ui';
import { AppLayout } from './AppLayout';
import { RedirectIfAuth, RequireAuth, RequireSession } from './guards';
import { NotFoundPage } from './NotFoundPage';

// Chargement différé par écran : la page d'accueil publique reste légère sur réseau mobile.
function page<M>(loader: () => Promise<M>, pick: (m: M) => ComponentType) {
  const C = lazy(async () => ({ default: pick(await loader()) }));
  return <C />;
}
const S = ({ children }: { children: ReactNode }) => (
  <Suspense fallback={<div className="grid min-h-dvh place-items-center"><LoadingBlock /></div>}>{children}</Suspense>
);

const landing = () => import('@/modules/landing/routes');
const auth = () => import('@/modules/auth/routes');
const profile = () => import('@/modules/profile/routes');
const debts = () => import('@/modules/debts/routes');
const groups = () => import('@/modules/groups/routes');
const expenses = () => import('@/modules/expenses/routes');
const subs = () => import('@/modules/subscriptions/routes');

export const router = createBrowserRouter([
  { path: '/', element: <S>{page(landing, (m) => m.LandingPage)}</S> },
  { path: '/tarifs', element: <S>{page(landing, (m) => m.PricingPage)}</S> },
  { path: '/cgu', element: <S>{page(landing, (m) => m.TermsPage)}</S> },
  { path: '/confidentialite', element: <S>{page(landing, (m) => m.PrivacyPage)}</S> },
  { path: '/connexion', element: <RedirectIfAuth><S>{page(auth, (m) => m.LoginPage)}</S></RedirectIfAuth> },
  { path: '/invite/:token', element: <S>{page(() => import('@/modules/invitations/routes'), (m) => m.InvitePage)}</S> },
  { path: '/invite', element: <S>{page(() => import('@/modules/invitations/routes'), (m) => m.InvitePage)}</S> },
  { path: '/bienvenue', element: <RequireSession><S>{page(profile, (m) => m.OnboardingPage)}</S></RequireSession> },
  {
    path: '/app',
    element: <RequireAuth />,
    children: [{
      element: <AppLayout />,
      children: [
        { index: true, element: page(() => import('@/modules/dashboard/routes'), (m) => m.DashboardPage) },
        { path: 'dettes', element: page(debts, (m) => m.DebtsListPage) },
        { path: 'dettes/nouvelle', element: page(debts, (m) => m.DebtFormPage) },
        { path: 'dettes/:id', element: page(debts, (m) => m.DebtDetailPage) },
        { path: 'dettes/:id/modifier', element: page(debts, (m) => m.DebtFormPage) },
        { path: 'contacts', element: page(() => import('@/modules/contacts/routes'), (m) => m.ContactsPage) },
        { path: 'groupes', element: page(groups, (m) => m.GroupsListPage) },
        { path: 'groupes/nouveau', element: page(groups, (m) => m.GroupFormPage) },
        { path: 'groupes/:id', element: page(groups, (m) => m.GroupDetailPage) },
        { path: 'groupes/:id/parametres', element: page(groups, (m) => m.GroupFormPage) },
        { path: 'groupes/:groupId/depenses/nouvelle', element: page(expenses, (m) => m.ExpenseFormPage) },
        { path: 'groupes/:groupId/depenses/:expenseId/modifier', element: page(expenses, (m) => m.ExpenseFormPage) },
        { path: 'historique', element: page(() => import('@/modules/history/routes'), (m) => m.HistoryPage) },
        { path: 'notifications', element: page(() => import('@/modules/notifications/routes'), (m) => m.NotificationsPage) },
        { path: 'premium', element: page(subs, (m) => m.PremiumPage) },
        { path: 'premium/retour', element: page(subs, (m) => m.PaymentReturnPage) },
        { path: 'premium/simulation', element: page(subs, (m) => m.MockCheckoutPage) },
        { path: 'profil', element: page(profile, (m) => m.ProfilePage) },
        { path: '*', element: <Navigate to="/app" replace /> },
      ],
    }],
  },
  { path: '*', element: <NotFoundPage /> },
]);
