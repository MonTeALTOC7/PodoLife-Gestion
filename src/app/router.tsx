import { lazy, Suspense, type ComponentType } from 'react'
import { createBrowserRouter, Outlet } from 'react-router'
import { RecoveryRedirect } from '@/auth/RecoveryRedirect'
import { RequireAuth } from '@/auth/RequireAuth'
import { TableSkeleton } from '@/components/ui/Skeleton'
import { DashboardPage } from '@/features/dashboard/DashboardPage'
import { LoginPage } from '@/features/auth/LoginPage'
import { NotFoundPage } from '@/features/system/NotFoundPage'
import { RouteError } from '@/features/system/RouteError'
import { AppShell } from '@/layout/AppShell'

function page<K extends string>(loader: () => Promise<Record<K, ComponentType>>, name: K) {
  const Component: ComponentType = lazy(() => loader().then((m) => ({ default: m[name] as ComponentType })))
  return (
    <Suspense fallback={<TableSkeleton rows={6} />}>
      <Component />
    </Suspense>
  )
}

const modules = () => import('@/features/modules/pages')

export function createAppRouter() {
  return createBrowserRouter(
    [
      {
        element: <RecoveryRedirect />,
        errorElement: <RouteError />,
        children: [
          { path: '/ingresar', element: <LoginPage />, errorElement: <RouteError /> },
          {
            path: '/recuperar',
            element: page(() => import('@/features/auth/RecoverPage'), 'RecoverPage'),
            errorElement: <RouteError />,
          },
          {
            path: '/restablecer',
            element: page(() => import('@/features/auth/ResetPasswordPage'), 'ResetPasswordPage'),
            errorElement: <RouteError />,
          },
          {
            path: '/',
            errorElement: <RouteError />,
            element: (
              <RequireAuth>
                <AppShell />
              </RequireAuth>
            ),
            children: [
              {
                errorElement: <RouteError />,
                element: <Outlet />,
                children: [
                  { index: true, element: <DashboardPage /> },
                  { path: 'agenda', element: page(() => import('@/features/agenda/AgendaPage'), 'AgendaPage') },
                  {
                    path: 'pacientes',
                    element: page(() => import('@/features/patients/PacientesPage'), 'PacientesPage'),
                  },
                  {
                    path: 'pacientes/:id',
                    element: page(() => import('@/features/patients/PatientDetailPage'), 'PatientDetailPage'),
                  },
                  {
                    path: 'servicios',
                    element: page(() => import('@/features/catalogs/ServiciosPage'), 'ServiciosPage'),
                  },
                  { path: 'ventas', element: page(() => import('@/features/ventas/VentasPage'), 'VentasPage') },
                  { path: 'caja', element: page(modules, 'CajaPage') },
                  {
                    path: 'inventario',
                    element: page(() => import('@/features/inventario/InventarioPage'), 'InventarioPage'),
                  },
                  { path: 'compras', element: page(modules, 'ComprasPage') },
                  { path: 'gastos', element: page(modules, 'GastosPage') },
                  { path: 'personal', element: page(() => import('@/features/catalogs/PersonalPage'), 'PersonalPage') },
                  { path: 'planilla', element: page(modules, 'PlanillaPage') },
                  {
                    path: 'reportes',
                    element: page(() => import('@/features/reportes/ReportesPage'), 'ReportesPage'),
                  },
                  {
                    path: 'configuracion/:seccion?',
                    element: page(() => import('@/features/settings/SettingsPage'), 'SettingsPage'),
                  },
                  { path: '*', element: <NotFoundPage /> },
                ],
              },
            ],
          },
        ],
      },
    ],
    { basename: import.meta.env.BASE_URL.replace(/\/$/, '') || '/' },
  )
}
