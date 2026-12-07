import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { SessionProvider, useSession } from './data/session';
import { CookbookProvider } from './data/cookbook';
import { Layout } from './components/Layout';
import { Spinner, NotFound } from './components/States';
import { ToastProvider } from './components/Toast';

const loadSignIn = () => import('./pages/SignIn');
const loadNoAccess = () => import('./pages/NoAccess');
const loadHome = () => import('./pages/Home');
const loadRecipeView = () => import('./pages/RecipeView');

// Kick off only the current screen's chunk in parallel with Firebase init (zero extra waterfall, zero unused route JS).
if (typeof window !== 'undefined') {
  const path = window.location.pathname;
  let hasMemberCache = false;
  try {
    hasMemberCache = !!localStorage.getItem('fkb.member');
  } catch {
    /* ignore storage errors */
  }
  if (!hasMemberCache) void loadSignIn();
  else if (path === '/') void loadHome();
  else if (/^\/r\/[^/]+$/.test(path)) void loadRecipeView();
}

const SignIn = lazy(loadSignIn);
const NoAccess = lazy(loadNoAccess);
const Home = lazy(loadHome);
const ImportPage = lazy(() => import('./pages/Import'));
const DraftPage = lazy(() => import('./pages/DraftPage'));
const NewRecipe = lazy(() => import('./pages/NewRecipe'));
const RecipeView = lazy(loadRecipeView);
const RecipeEditPage = lazy(() => import('./pages/RecipeEditPage'));
const Collections = lazy(() => import('./pages/Collections'));
const CollectionView = lazy(() => import('./pages/CollectionView'));
const CollectionPrint = lazy(() => import('./pages/CollectionPrint'));
const Drafts = lazy(() => import('./pages/Drafts'));
const Settings = lazy(() => import('./pages/Settings'));
const Admin = lazy(() => import('./pages/Admin'));

function Gate() {
  const { status } = useSession();
  if (status === 'loading') return <Spinner />;
  if (status === 'signedOut') return <SignIn />;
  if (status === 'noAccess') return <NoAccess />;
  return (
    <CookbookProvider>
      <Routes>
        <Route path="c/:id/print" element={<CollectionPrint />} />
        <Route element={<Layout />}>
          <Route index element={<Home />} />
          <Route path="import" element={<ImportPage />} />
          <Route path="new" element={<NewRecipe />} />
          <Route path="drafts" element={<Drafts />} />
          <Route path="drafts/:id" element={<DraftPage />} />
          <Route path="r/:id" element={<RecipeView />} />
          <Route path="r/:id/edit" element={<RecipeEditPage />} />
          <Route path="c" element={<Collections />} />
          <Route path="c/:id" element={<CollectionView />} />
          <Route path="settings" element={<Settings />} />
          <Route path="admin" element={<Admin />} />
          <Route path="*" element={<NotFound />} />
        </Route>
      </Routes>
    </CookbookProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <Suspense fallback={<Spinner />}>
            <Gate />
          </Suspense>
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
