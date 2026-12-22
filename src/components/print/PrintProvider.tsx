import { useCallback, useEffect, useMemo, useState, type ReactNode } from 'react'
import { createPortal } from 'react-dom'
import { InPrintAreaContext, PrintContext } from './print-context'

/**
 * Impresión sin dependencias: el contenido se monta en un contenedor propio fuera de la aplicación
 * y la hoja de estilos de impresión oculta todo lo demás. «Guardar como PDF» del navegador produce
 * el PDF sin servicios externos.
 */
export function PrintProvider({ children }: { children: ReactNode }) {
  const [job, setJob] = useState<{ content: ReactNode; title?: string } | null>(null)

  useEffect(() => {
    if (!job) return
    const previousTitle = document.title
    if (job.title) document.title = job.title
    const done = () => {
      document.title = previousTitle
      setJob(null)
    }
    window.addEventListener('afterprint', done, { once: true })
    const frame = requestAnimationFrame(() => window.print())
    return () => {
      cancelAnimationFrame(frame)
      window.removeEventListener('afterprint', done)
      document.title = previousTitle
    }
  }, [job])

  const print = useCallback((content: ReactNode, title?: string) => setJob({ content, title }), [])
  const api = useMemo(() => ({ print }), [print])

  return (
    <PrintContext value={api}>
      {children}
      {job &&
        createPortal(
          <div className="print-area">
            <InPrintAreaContext value>{job.content}</InPrintAreaContext>
          </div>,
          document.body,
        )}
    </PrintContext>
  )
}
