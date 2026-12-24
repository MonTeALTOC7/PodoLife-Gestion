import { useAuth } from '@/auth/AuthContext'
import { Dialog } from '@/components/ui/Dialog'
import { Kbd } from '@/components/ui/Kbd'
import { MODULES, canOpenModule } from '@/navigation/modules'

export function ShortcutsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { can } = useAuth()
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title="Atajos de teclado"
      description="Disponibles en escritorio y tablet con teclado."
    >
      <dl className="grid gap-2 text-sm">
        <Row keys={['Ctrl', 'K']} label="Buscar módulo o acción" />
        <Row keys={['N']} label="Abrir el menú «Nuevo»" />
        <Row keys={['?']} label="Mostrar esta ayuda" />
      </dl>
      <h3 className="mt-5 mb-2 text-sm font-semibold text-ink-900">Ir a un módulo</h3>
      <dl className="grid gap-2 text-sm sm:grid-cols-2">
        {MODULES.filter((m) => canOpenModule(m.id, can)).map((m) => (
          <Row key={m.id} keys={['G', m.hotkey.toUpperCase()]} label={m.label} />
        ))}
      </dl>
    </Dialog>
  )
}

function Row({ keys, label }: { keys: string[]; label: string }) {
  return (
    <div className="flex items-center justify-between gap-3 rounded-lg bg-ink-50 px-3 py-2">
      <dt className="text-ink-700">{label}</dt>
      <dd className="flex items-center gap-1">
        {keys.map((k, i) => (
          <Kbd key={i}>{k}</Kbd>
        ))}
      </dd>
    </div>
  )
}
