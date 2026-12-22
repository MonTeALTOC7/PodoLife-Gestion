import { FileSpreadsheet, Printer } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { PrintDocument } from '@/components/print/PrintDocument'
import { usePrint } from '@/components/print/print-context'
import { Button } from '@/components/ui/Button'
import { useToast } from '@/components/ui/Toast'
import { useSettings } from '@/data/queries'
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
  useSettings() // Datos de la clínica listos para el encabezado del documento.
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
            <PrintDocument title={title} period={`Período: ${range}`}>
              {printContent()}
            </PrintDocument>,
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
