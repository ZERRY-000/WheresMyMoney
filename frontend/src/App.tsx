import { MutationCache, QueryCache, QueryClient, QueryClientProvider, type QueryKey } from '@tanstack/react-query'
import { createBrowserRouter, Navigate, RouterProvider } from 'react-router-dom'

import { ApiError, isUnauthorized, ME_KEY } from '@/api'
import { RequireAuth } from '@/components/RequireAuth'
import { Toaster } from '@/components/ui/sonner'
import { AccountPage } from '@/pages/AccountPage'
import { DashboardPage } from '@/pages/DashboardPage'
import { LandingPage } from '@/pages/LandingPage'
import { LoginPage } from '@/pages/LoginPage'
import { LogoutPage } from '@/pages/LogoutPage'
import { ManagementPage } from '@/pages/ManagementPage'
import { PrivacyPage } from '@/pages/PrivacyPage'
import { TransactionFormPage } from '@/pages/TransactionFormPage'

// A 401 from any call means the session is gone (cookie expired, user deleted): refetch
// /users/me so RequireAuth sees the 401 and sends the user to /login. Login itself doesn't
// go through a query or mutation, so a wrong password doesn't trigger this.
function onUnauthorized(err: unknown, key?: QueryKey) {
  if (isUnauthorized(err) && key?.[0] !== ME_KEY[0]) void queryClient.invalidateQueries({ queryKey: ME_KEY })
}

const queryClient: QueryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      // a 4xx won't change on retry; a network error or 5xx gets two more tries
      retry: (count, err) => !(err instanceof ApiError && err.status >= 400 && err.status < 500) && count < 2,
    },
  },
  queryCache: new QueryCache({ onError: (err, query) => onUnauthorized(err, query.queryKey) }),
  mutationCache: new MutationCache({ onError: (err) => onUnauthorized(err) }),
})

// A data router (not <BrowserRouter>), so Management can use useBlocker to ask before
// leaving with unsaved changes. Logout is a route too, so leaving through it is asked as well.
const router = createBrowserRouter([
  { path: '/', element: <LandingPage /> },
  { path: '/login', element: <LoginPage /> },
  { path: '/logout', element: <LogoutPage /> },
  { path: '/privacy', element: <PrivacyPage /> },
  { path: '/management', element: <RequireAuth><ManagementPage /></RequireAuth> },
  // phones: add / edit one transaction (pages/TransactionFormPage)
  { path: '/management/new', element: <RequireAuth><TransactionFormPage /></RequireAuth> },
  { path: '/management/edit/:id', element: <RequireAuth><TransactionFormPage /></RequireAuth> },
  { path: '/dashboard', element: <RequireAuth><DashboardPage /></RequireAuth> },
  { path: '/account', element: <RequireAuth><AccountPage /></RequireAuth> },
  { path: '*', element: <Navigate to="/" replace /> },
])

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <RouterProvider router={router} />
      {/* on phones, clear of BottomNav (56px + safe area) */}
      <Toaster position="bottom-right" mobileOffset={{ bottom: 'calc(72px + env(safe-area-inset-bottom))' }} />
    </QueryClientProvider>
  )
}
