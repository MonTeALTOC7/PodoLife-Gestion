import { Percent, Wallet } from 'lucide-react'
import { Link } from 'react-router'
import { Spinner } from '@/components/ui/Spinner'
import { useCommissionRules } from '@/data/queries'
import { clinicDateKey, formatDateKey } from '@/lib/format'
import type { CommissionTarget } from '@/types/domain'
import { rulesForStaff } from './staff-rules'
import { percentFromRate } from './schemas'

const TARGET: Record<CommissionTarget, string> = {
  servicio: 'Servicios',
  producto: 'Venta de productos',
  equipo: 'Equipo',
}

const linkClass = 'text-sm font-medium text-teal-700 underline-offset-4 hover:underline'

/**
 * Resumen de cómo se le paga a la persona, en su ficha: comisiones vigentes (solo lectura, se
 * administran en Configuración con sus vigencias) y qué se registra al preparar la planilla.
 */
export function StaffPayInfo({ staffId }: { staffId: string }) {
  const rules = useCommissionRules()
  const today = clinicDateKey()
  const list = rules.data ? rulesForStaff(rules.data, staffId, today) : []
  return (
    <section aria-labelledby="pago-persona" className="flex flex-col gap-3 rounded-xl border border-line p-4">
      <h3 id="pago-persona" className="flex items-center gap-1.5 text-sm font-semibold text-ink-800">
        <Percent className="size-4 text-teal-700" aria-hidden /> Comisiones vigentes
      </h3>
      {rules.isPending ? (
        <Spinner label="Cargando comisiones" />
      ) : rules.isError ? (
        <p className="text-sm text-rose-700">No se pudieron cargar las comisiones.</p>
      ) : list.length === 0 ? (
        <p className="text-sm text-ink-600">Sin reglas de comisión vigentes para esta persona.</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line text-sm" aria-label="Comisiones vigentes">
          {list.map((r) => (
            <li key={r.id} className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5 py-1.5">
              <span>
                <span className="font-medium text-ink-900">{r.name}</span>{' '}
                <span className="text-ink-500">
                  · {TARGET[r.appliesTo]}
                  {r.serviceName ? ` · ${r.serviceName}` : ''} · {r.staffId ? 'Individual' : 'General'} · desde{' '}
                  {formatDateKey(r.validFrom, { day: 'numeric', month: 'short', year: 'numeric' })}
                </span>
              </span>
              <span className="font-semibold text-ink-900 tabular-nums">{percentFromRate(r.rate)} %</span>
            </li>
          ))}
        </ul>
      )}
      <Link to="/configuracion/comisiones" className={linkClass}>
        Administrar comisiones y sus vigencias
      </Link>
      <div className="flex gap-2 border-t border-line pt-3 text-xs text-ink-600">
        <Wallet className="mt-0.5 size-3.5 shrink-0 text-teal-700" aria-hidden />
        <p>
          Extras, otras deducciones y adelantos se registran al preparar cada planilla, con su concepto. Las deducciones
          legales (INSS, IR) no se calculan automáticamente. Cambiar el salario crea una nueva vigencia y no modifica
          planillas ya aprobadas.
        </p>
      </div>
    </section>
  )
}
