import { FileSpreadsheet, Printer } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { usePrint } from '@/components/print/print-context'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { downloadExcel, type ExcelSheet } from '@/lib/export-excel'
import { periodLabel } from './report-format'

/** Botones «Imprimir o PDF» y «Excel» de un reporte. */
export function ReportActions({
  title,
  from,
  to,
  printContent,
  sheets,
  disabled,
}: {
  title: string
  from: string
  to: string
  printContent: () => ReactNode
  sheets: () => ExcelSheet<never>[]
  disabled?: boolean
}) {
  const { print } = usePrint()
  const toast = useToast()
  const [exporting, setExporting] = useState(false)
  const range = periodLabel(from, to)
  return (
    <div className="flex flex-wrap gap-2">
      <Button
        variant="secondary"
        size="sm"
        icon={<Printer className="size-4" />}
        disabled={disabled}
        onClick={() =>
          print(
            <div>
              <p style={{ fontSize: '9pt' }}>Podo Life · Clínica Podológica</p>
              <h1 style={{ fontSize: '15pt', fontWeight: 700, margin: '2pt 0' }}>{title}</h1>
              <p style={{ fontSize: '10pt', marginBottom: '8pt' }}>Período: {range}</p>
              {printContent()}
            </div>,
            `${title} ${from}`,
          )
        }
      >
        Imprimir o PDF
      </Button>
      <Button
        variant="secondary"
        size="sm"
        icon={<FileSpreadsheet className="size-4" />}
        disabled={disabled}
        loading={exporting}
        onClick={async () => {
          setExporting(true)
          try {
            await downloadExcel(`${title} ${from} a ${to}`.replace(/[^\p{L}\p{N} _-]/gu, ''), sheets())
          } catch (e) {
            toast.error('No se pudo exportar', e instanceof Error ? e.message : undefined)
          } finally {
            setExporting(false)
          }
        }}
      >
        Excel
      </Button>
    </div>
  )
}
