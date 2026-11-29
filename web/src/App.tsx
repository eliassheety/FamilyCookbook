import { lazy, Suspense } from 'react';
import { BrowserRouter, Route, Routes } from 'react-router';
import { SessionProvider, useSession } from './data/session';
import { CookbookProvider } from './data/cookbook';
import { Layout } from './components/Layout';
import { Spinner, NotFound } from './components/States';
import { ToastProvider } from './components/Toast';
import SignIn from './pages/SignIn';
import NoAccess from './pages/NoAccess';
import Home from './pages/Home';

const ImportPage = lazy(() => import('./pages/Import'));
const DraftPage = lazy(() => import('./pages/DraftPage'));
const NewRecipe = lazy(() => import('./pages/NewRecipe'));
const RecipeView = lazy(() => import('./pages/RecipeView'));
const RecipeEditPage = lazy(() => import('./pages/RecipeEditPage'));
const Collections = lazy(() => import('./pages/Collections'));
const CollectionView = lazy(() => import('./pages/CollectionView'));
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
      <Suspense fallback={<Spinner />}>
        <Routes>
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
      </Suspense>
    </CookbookProvider>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <SessionProvider>
          <Gate />
        </SessionProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
