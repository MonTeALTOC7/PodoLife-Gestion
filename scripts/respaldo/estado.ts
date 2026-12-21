/**
 * Estado de los respaldos a partir de las ejecuciones y los artefactos de GitHub Actions.
 * Lógica pura (sin red) para poder probarla: la usan el respaldo (para no duplicar la copia del día)
 * y el vigía (para lanzar la copia que falte y alertar).
 */

/** Zona de la clínica. Nicaragua no tiene horario de verano. */
export const ZONA_CLINICA = 'America/Managua'

/** Copia guardada: artefacto `respaldo-<id>` que solo se sube si la restauración se verificó. */
export interface Copia {
  nombre: string
  creada: string
  expirada: boolean
}

/** Ejecución del flujo «Respaldo de la base de datos». */
export interface Ejecucion {
  id: number
  evento: string
  estado: string
  conclusion: string | null
  creada: string
  url: string
}

export interface Opciones {
  /** Horas sin copia verificada a partir de las cuales se alerta (un día y un margen). */
  maxHorasSinCopia: number
  /** Tras un intento (correcto o no), horas que el vigía espera antes de lanzar otro. */
  esperaHoras: number
  /** Hora de la clínica desde la que el vigía lanza la copia que falte (después del primer intento programado). */
  horaMinima: number
}

export const OPCIONES: Opciones = { maxHorasSinCopia: 26, esperaHoras: 6, horaMinima: 4 }

export type Alerta = { motivo: 'fallo' | 'sin_copia'; texto: string }

export interface Evaluacion {
  hoy: string
  ultimaCopia: Copia | null
  horasDesdeCopia: number | null
  copiaHoy: boolean
  enCurso: boolean
  lanzar: boolean
  motivoNoLanzar: string | null
  alerta: Alerta | null
}

const HORA = 3_600_000
const FALLAS = new Set(['failure', 'timed_out', 'startup_failure'])

/** Fecha (AAAA-MM-DD) de la clínica para un instante. */
export function fechaClinica(instante: string | Date): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: ZONA_CLINICA,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date(instante))
}

/** Hora (0–23) de la clínica para un instante. */
export function horaClinica(instante: string | Date): number {
  const h = new Intl.DateTimeFormat('en-GB', { timeZone: ZONA_CLINICA, hour: '2-digit', hourCycle: 'h23' }).format(
    new Date(instante),
  )
  return Number(h)
}

const porFechaDesc = <T extends { creada: string }>(a: T, b: T) => Date.parse(b.creada) - Date.parse(a.creada)

/** Copias vigentes (no expiradas), de la más reciente a la más antigua. */
export function copiasVigentes(copias: Copia[]): Copia[] {
  return copias.filter((c) => !c.expirada && c.nombre.startsWith('respaldo-')).sort(porFechaDesc)
}

/** ¿Hay una copia verificada con la fecha de hoy en la clínica? */
export function hayCopiaHoy(copias: Copia[], ahora: Date): boolean {
  const ultima = copiasVigentes(copias)[0]
  return !!ultima && fechaClinica(ultima.creada) === fechaClinica(ahora)
}

export function evaluar(copias: Copia[], ejecuciones: Ejecucion[], ahora: Date, op: Opciones = OPCIONES): Evaluacion {
  const hoy = fechaClinica(ahora)
  const ultimaCopia = copiasVigentes(copias)[0] ?? null
  const horasDesdeCopia = ultimaCopia ? (ahora.getTime() - Date.parse(ultimaCopia.creada)) / HORA : null
  const copiaHoy = !!ultimaCopia && fechaClinica(ultimaCopia.creada) === hoy
  const ordenadas = [...ejecuciones].sort(porFechaDesc)
  const enCurso = ordenadas.some((e) => e.estado !== 'completed')
  const ultimoIntento = ordenadas[0]
  const horasDesdeIntento = ultimoIntento ? (ahora.getTime() - Date.parse(ultimoIntento.creada)) / HORA : null

  let motivoNoLanzar: string | null = null
  if (copiaHoy) motivoNoLanzar = 'ya hay una copia verificada de hoy'
  else if (enCurso) motivoNoLanzar = 'hay un respaldo en curso'
  else if (horasDesdeIntento !== null && horasDesdeIntento < op.esperaHoras)
    motivoNoLanzar = `hubo un intento hace ${horasDesdeIntento.toFixed(1)} h`
  else if (horaClinica(ahora) < op.horaMinima) motivoNoLanzar = `antes de las ${op.horaMinima}:00 en la clínica`

  // Fallo: la última ejecución terminada falló y no hay copia posterior a ella.
  const ultimaTerminada = ordenadas.find((e) => e.estado === 'completed')
  const fallo =
    ultimaTerminada &&
    FALLAS.has(ultimaTerminada.conclusion ?? '') &&
    (!ultimaCopia || Date.parse(ultimaCopia.creada) < Date.parse(ultimaTerminada.creada))
      ? ultimaTerminada
      : null

  let alerta: Alerta | null = null
  if (fallo) {
    alerta = { motivo: 'fallo', texto: `El último respaldo (${fallo.creada}) falló: ${fallo.url}` }
  } else if (horasDesdeCopia === null) {
    alerta = { motivo: 'sin_copia', texto: 'No hay ninguna copia verificada vigente.' }
  } else if (horasDesdeCopia > op.maxHorasSinCopia) {
    alerta = {
      motivo: 'sin_copia',
      texto: `La última copia verificada tiene ${Math.floor(horasDesdeCopia)} h (${ultimaCopia!.creada}).`,
    }
  }

  return {
    hoy,
    ultimaCopia,
    horasDesdeCopia,
    copiaHoy,
    enCurso,
    lanzar: motivoNoLanzar === null,
    motivoNoLanzar,
    alerta,
  }
}
