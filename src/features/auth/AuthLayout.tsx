import type { ReactNode } from 'react'
import { BrandLogo } from '@/components/BrandLogo'
import { QaBanner } from '@/layout/QaBanner'

/** Pantalla de acceso: panel de marca + tarjeta. */
export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="flex min-h-dvh flex-col">
      <QaBanner />
      <div className="grid flex-1 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,1fr)]">
        <aside className="relative hidden overflow-hidden bg-ink-900 lg:flex lg:flex-col lg:justify-between lg:p-12">
          <div
            aria-hidden
            className="pointer-events-none absolute -top-32 -right-32 size-[28rem] rounded-full bg-teal-500/20 blur-3xl"
          />
          <div
            aria-hidden
            className="pointer-events-none absolute -bottom-40 -left-24 size-[26rem] rounded-full bg-leaf-500/15 blur-3xl"
          />
          <div className="relative">
            <BrandLogo variant="light" size="lg" />
          </div>
          <div className="relative max-w-md">
            <p className="font-display text-3xl leading-tight font-bold text-white">
              La operación de la clínica, registrada una sola vez.
            </p>
            <p className="mt-4 text-base text-ink-200">
              Agenda, atención, ventas, inventario, caja y planilla conectados en un mismo sistema.
            </p>
          </div>
          <p className="relative text-xs text-ink-400">Uso interno · Podo Life Clínica Podológica</p>
        </aside>
        <main className="flex items-center justify-center px-4 py-10 sm:px-8">
          <div className="w-full max-w-sm">
            <div className="mb-8 lg:hidden">
              <BrandLogo size="lg" />
            </div>
            {children}
          </div>
        </main>
      </div>
    </div>
  )
}
