import type { CSSProperties, ReactNode } from 'react'

/**
 * Tamaño de un monto que siempre cabe en su tarjeta: se calcula con el ancho real del contenedor
 * (unidades `cqw`) y el número de caracteres, así C$ 1,234,567.89 y C$ -0.50 usan la misma regla
 * en pantalla, en teléfono y en el PDF. Nunca pasa de 1.125 rem ni baja de 0.7 rem.
 */
export function fitAmountStyle(value: ReactNode): CSSProperties | undefined {
  if (typeof value !== 'string' && typeof value !== 'number') return undefined
  const chars = Math.max(String(value).length, 6)
  // ≈0.62 em por carácter en cifras tabulares con la tipografía de títulos.
  return { fontSize: `clamp(0.7rem, calc(100cqw / ${(chars * 0.62).toFixed(2)}), 1.125rem)` }
}
