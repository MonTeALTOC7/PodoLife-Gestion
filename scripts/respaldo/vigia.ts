/**
 * Vigía de los respaldos (GitHub Actions, sin servicios externos).
 *
 *   node scripts/respaldo/vigia.ts decidir   → en el respaldo: ¿hace falta la copia de hoy? (escribe `ejecutar`)
 *   node scripts/respaldo/vigia.ts vigilar   → lanza la copia que falte, abre o cierra la alerta y
 *                                              mantiene activos los flujos programados
 *
 * Variables: GITHUB_TOKEN, GITHUB_REPOSITORY (las pone Actions), EVENTO y SOLO_SI_FALTA (decidir),
 * SIMULAR=1 (vigilar sin escribir nada), DATOS=<archivo.json> (sin red: { copias, ejecuciones, ahora }).
 * Solo imprime fechas, estados y enlaces de ejecuciones: nunca contenido de la base ni secretos.
 */
import { appendFileSync, readFileSync } from 'node:fs'
import { evaluar, hayCopiaHoy, type Copia, type Ejecucion } from './estado.ts'

const FLUJO_RESPALDO = 'respaldo.yml'
const FLUJO_VIGIA = 'vigia-respaldo.yml'
const TITULO_ALERTA = 'Alerta: respaldo de la base de datos'

const api = process.env.GITHUB_API_URL ?? 'https://api.github.com'
const repo = process.env.GITHUB_REPOSITORY ?? ''
const simular = process.env.SIMULAR === '1'

function salida(nombre: string, valor: string) {
  if (process.env.GITHUB_OUTPUT) appendFileSync(process.env.GITHUB_OUTPUT, `${nombre}=${valor}\n`)
}
function resumen(lineas: string[]) {
  console.log(lineas.join('\n'))
  if (process.env.GITHUB_STEP_SUMMARY) appendFileSync(process.env.GITHUB_STEP_SUMMARY, `${lineas.join('\n')}\n`)
}

async function gh<T>(metodo: string, ruta: string, cuerpo?: unknown): Promise<T> {
  const token = process.env.GITHUB_TOKEN
  if (!token || !repo) throw new Error('Faltan GITHUB_TOKEN o GITHUB_REPOSITORY.')
  const r = await fetch(`${api}/repos/${repo}${ruta}`, {
    method: metodo,
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      ...(cuerpo ? { 'Content-Type': 'application/json' } : {}),
    },
    body: cuerpo ? JSON.stringify(cuerpo) : undefined,
  })
  if (!r.ok) throw new Error(`GitHub ${metodo} ${ruta}: HTTP ${r.status}`)
  return (r.status === 204 ? undefined : await r.json()) as T
}

interface Datos {
  copias: Copia[]
  ejecuciones: Ejecucion[]
  ahora: Date
}

async function leerDatos(): Promise<Datos> {
  if (process.env.DATOS) {
    const d = JSON.parse(readFileSync(process.env.DATOS, 'utf8')) as Omit<Datos, 'ahora'> & { ahora?: string }
    return { copias: d.copias, ejecuciones: d.ejecuciones, ahora: new Date(d.ahora ?? Date.now()) }
  }
  const copias: Copia[] = []
  for (let page = 1; page <= 5; page++) {
    type A = { name: string; created_at: string; expired: boolean }
    const r = await gh<{ artifacts: A[] }>('GET', `/actions/artifacts?per_page=100&page=${page}`)
    for (const a of r.artifacts)
      if (a.name.startsWith('respaldo-')) copias.push({ nombre: a.name, creada: a.created_at, expirada: a.expired })
    if (r.artifacts.length < 100) break
  }
  // Solo cuentan las ejecuciones de main: las de otras ramas no pueden usar las credenciales de producción.
  type W = {
    id: number
    event: string
    status: string
    conclusion: string | null
    created_at: string
    html_url: string
  }
  const runs = await gh<{ workflow_runs: W[] }>(
    'GET',
    `/actions/workflows/${FLUJO_RESPALDO}/runs?branch=main&per_page=30`,
  )
  const ejecuciones = runs.workflow_runs.map((w) => ({
    id: w.id,
    evento: w.event,
    estado: w.status,
    conclusion: w.conclusion,
    creada: w.created_at,
    url: w.html_url,
  }))
  return { copias, ejecuciones, ahora: new Date() }
}

async function decidir() {
  const evento = process.env.EVENTO ?? ''
  const soloSiFalta = evento === 'schedule' || process.env.SOLO_SI_FALTA === 'true'
  if (!soloSiFalta) {
    resumen(['Respaldo solicitado explícitamente: se ejecuta.'])
    salida('ejecutar', 'true')
    return
  }
  const { copias, ahora } = await leerDatos()
  const ya = hayCopiaHoy(copias, ahora)
  resumen([
    ya
      ? 'Ya hay una copia verificada de hoy (fecha de la clínica): este intento no duplica el respaldo.'
      : 'No hay copia verificada de hoy: se ejecuta el respaldo.',
  ])
  salida('ejecutar', String(!ya))
}

type Issue = { number: number; title: string; body: string | null; pull_request?: unknown }

async function alertaAbierta(): Promise<Issue | undefined> {
  const abiertas = await gh<Issue[]>('GET', '/issues?state=open&creator=github-actions%5Bbot%5D&per_page=100')
  return abiertas.find((i) => !i.pull_request && i.title === TITULO_ALERTA)
}

async function vigilar() {
  const { copias, ejecuciones, ahora } = await leerDatos()
  const e = evaluar(copias, ejecuciones, ahora)
  const lineas = [
    `## Vigía de respaldos — ${e.hoy} (fecha de la clínica)`,
    `- Última copia verificada: ${e.ultimaCopia ? `${e.ultimaCopia.creada} (${e.horasDesdeCopia!.toFixed(1)} h)` : 'ninguna vigente'}`,
    `- Copia de hoy: ${e.copiaHoy ? 'sí' : 'no'}`,
    `- Lanzar respaldo: ${e.lanzar ? 'sí' : `no (${e.motivoNoLanzar})`}`,
    `- Alerta: ${e.alerta ? e.alerta.texto : 'ninguna'}`,
  ]
  if (simular) {
    resumen([...lineas, '', '_Simulación: no se lanzó nada ni se modificaron alertas._'])
    return
  }

  // Un repositorio público sin actividad durante 60 días desactiva sus flujos programados:
  // reactivarlos en cada pasada (operación idempotente) los mantiene en servicio.
  for (const flujo of [FLUJO_RESPALDO, FLUJO_VIGIA]) await gh('PUT', `/actions/workflows/${flujo}/enable`)

  if (e.lanzar) {
    await gh('POST', `/actions/workflows/${FLUJO_RESPALDO}/dispatches`, {
      ref: 'main',
      inputs: { solo_si_falta: 'true' },
    })
    lineas.push('- Se lanzó el respaldo de hoy.')
  }

  const abierta = await alertaAbierta()
  if (e.alerta) {
    const cuerpo = [
      'El vigía de respaldos detectó un problema. No hace falta ninguna acción de la clínica.',
      '',
      `- ${e.alerta.texto}`,
      `- Última copia verificada: ${e.ultimaCopia?.creada ?? 'ninguna vigente'}`,
      `- Revisado: ${ahora.toISOString()}`,
      '',
      'Qué hacer: Actions → «Respaldo de la base de datos» → «Run workflow» y revisar el registro del paso que falló.',
      'Esta alerta se cierra sola cuando hay una copia verificada posterior.',
    ].join('\n')
    if (!abierta) {
      await gh('POST', '/issues', { title: TITULO_ALERTA, body: cuerpo })
      lineas.push('- Se abrió la alerta.')
    } else if ((abierta.body ?? '').split('\n')[2] !== `- ${e.alerta.texto}`) {
      await gh('PATCH', `/issues/${abierta.number}`, { body: cuerpo })
      lineas.push(`- Se actualizó la alerta #${abierta.number}.`)
    }
  } else if (abierta) {
    await gh('POST', `/issues/${abierta.number}/comments`, {
      body: `Resuelto: copia verificada del ${e.ultimaCopia?.creada}.`,
    })
    await gh('PATCH', `/issues/${abierta.number}`, { state: 'closed', state_reason: 'completed' })
    lineas.push(`- Se cerró la alerta #${abierta.number}.`)
  }
  resumen(lineas)
  // La ejecución queda en rojo mientras haya alerta, para que también se vea en Actions.
  if (e.alerta) process.exitCode = 1
}

const comando = process.argv[2]
if (comando === 'decidir') await decidir()
else if (comando === 'vigilar') await vigilar()
else {
  console.error('Uso: node scripts/respaldo/vigia.ts decidir|vigilar')
  process.exitCode = 2
}
