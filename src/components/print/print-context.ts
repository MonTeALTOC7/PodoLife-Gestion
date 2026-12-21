import { createContext, use, type ReactNode } from 'react'

export interface PrintApi {
  /** Imprime (o guarda como PDF desde el diálogo del navegador) solo el contenido indicado. */
  print: (content: ReactNode, title?: string) => void
}

export const PrintContext = createContext<PrintApi | null>(null)

export function usePrint(): PrintApi {
  const api = use(PrintContext)
  if (!api) throw new Error('usePrint debe usarse dentro de PrintProvider')
  return api
}
