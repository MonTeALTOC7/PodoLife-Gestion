/**
 * Verificación del sitio publicado contra Supabase oficial, SIN crear datos:
 * HTTPS y cabeceras, rutas de la SPA, PWA instalable, RLS sin sesión, rechazo de contraseña incorrecta,
 * ingreso real, persistencia de la sesión, lectura de los catálogos precargados (solo conteos) y
 * sincronización en tiempo real entre dos sesiones (guardando la configuración con sus mismos valores).
 *
 * Variables: SITE_URL, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, PODOLIFE_ADMIN_EMAIL, PODOLIFE_ADMIN_PASSWORD,
 * RECUPERACION=1 (opcional: envía el correo de recuperación al administrador).
 * Sin PODOLIFE_ADMIN_EMAIL/PASSWORD se ejecutan solo las verificaciones públicas (sitio, PWA, RLS sin sesión)
 * y las que requieren ingresar se informan como omitidas: así los secretos del administrador pueden
 * retirarse de GitHub al entregar el sistema sin que la verificación falle.
 * Nunca imprime correos, claves ni contenido de registros.
 */
import { chromium } from '@playwright/test'
import { createClient, type SupabaseClient } from '@supabase/supabase-js'

const env = (name: string) => {
  const v = process.env[name]
  if (!v) throw new Error(`Falta la variable ${name}.`)
  return v
}
const site = env('SITE_URL').replace(/\/$/, '')
const supabaseUrl = env('SUPABASE_URL')
const key = env('SUPABASE_PUBLISHABLE_KEY')
const email = process.env.PODOLIFE_ADMIN_EMAIL ?? ''
const password = process.env.PODOLIFE_ADMIN_PASSWORD ?? ''
const conCuenta = Boolean(email && password)
if (!conCuenta) console.log('Sin credenciales del administrador: se omiten las verificaciones que requieren ingresar.')

let failures = 0
const check = async (name: string, fn: () => Promise<string | void>) => {
  try {
    const detail = await fn()
    console.log(`✓ ${name}${detail ? ` — ${detail}` : ''}`)
  } catch (e) {
    failures++
    console.log(`✗ ${name} — ${e instanceof Error ? e.message : String(e)}`)
  }
}
/** Verificación que requiere ingresar: se omite (sin fallar) cuando no hay credenciales. */
const checkCuenta = async (name: string, fn: () => Promise<string | void>) => {
  if (!conCuenta) return console.log(`– ${name} — omitida (sin credenciales)`)
  await check(name, fn)
}
const assert = (ok: unknown, message: string) => {
  if (!ok) throw new Error(message)
}
const client = () => createClient(supabaseUrl, key, { auth: { persistSession: false, autoRefreshToken: false } })
const signedIn = async () => {
  const c = client()
  const { error } = await c.auth.signInWithPassword({ email, password })
  if (error) throw new Error(`ingreso rechazado (${error.message})`)
  return c
}

await check('HTTPS, cabeceras de seguridad y rutas de la aplicación', async () => {
  assert(site.startsWith('https://'), 'el sitio no usa HTTPS')
  const home = await fetch(site)
  assert(home.ok, `inicio respondió ${home.status}`)
  for (const h of ['content-security-policy', 'x-frame-options', 'strict-transport-security'])
    assert(home.headers.get(h), `falta la cabecera ${h}`)
  for (const path of ['/caja', '/ventas', '/planilla', '/restablecer']) {
    const r = await fetch(site + path)
    assert(r.ok && (await r.text()).includes('<div id="root">'), `${path} respondió ${r.status}`)
  }
})

await check('Sin sesión no se leen datos (RLS)', async () => {
  const c = client()
  for (const table of ['clinic_settings', 'patients', 'items', 'staff_members', 'sales']) {
    const { data, error } = await c.from(table).select('id').limit(1)
    // Un error de red no prueba nada: solo vale «sin filas» o un rechazo de permisos de la base.
    assert(!error || error.code === '42501', `${table}: ${error?.message ?? ''}`)
    assert((data ?? []).length === 0, `${table} es legible sin sesión`)
  }
})

await checkCuenta('Contraseña incorrecta rechazada', async () => {
  const { error } = await client().auth.signInWithPassword({ email, password: `${password}-incorrecta` })
  assert(
    error?.status === 400,
    error ? `respuesta inesperada (${error.message})` : 'ingresó con una contraseña incorrecta',
  )
})

let a: SupabaseClient | null = null
await checkCuenta('Ingreso del administrador y catálogos precargados', async () => {
  a = await signedIn()
  const counts: string[] = []
  for (const table of ['branches', 'payment_methods', 'items', 'services', 'staff_members', 'commission_rules']) {
    const { count, error } = await a.from(table).select('*', { count: 'exact', head: true })
    if (error) throw new Error(`${table}: ${error.message}`)
    counts.push(`${table} ${count}`)
  }
  assert(
    !counts.some((c) => c.endsWith(' 0') && /branches|payment_methods/.test(c)),
    'faltan sucursales o medios de pago',
  )
  return counts.join(', ')
})

await checkCuenta('Sincronización en tiempo real entre dos sesiones', async () => {
  assert(a, 'sin sesión')
  const b = await signedIn()
  const { data: before, error } = await a!.from('clinic_settings').select('*').eq('id', 1).single()
  if (error) throw new Error(error.message)
  const received = new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('el segundo dispositivo no recibió el cambio en 20 s')), 20_000)
    const channel = b
      .channel('verificacion')
      .on('postgres_changes', { event: 'UPDATE', schema: 'public', table: 'clinic_settings' }, () => {
        clearTimeout(timer)
        void b.removeChannel(channel)
        resolve()
      })
      .subscribe(async (status) => {
        if (status !== 'SUBSCRIBED') return
        // Mismos valores: no cambia ningún dato, pero la base registra la actualización.
        const { error: e } = await a!.from('clinic_settings').update({ trade_name: before.trade_name }).eq('id', 1)
        if (e) reject(new Error(e.message))
      })
  })
  await received
  const { data: after } = await b.from('clinic_settings').select('trade_name').eq('id', 1).single()
  assert(after?.trade_name === before.trade_name, 'la configuración cambió')
})

const browser = await chromium.launch()
try {
  await check('PWA instalable (manifiesto, iconos y service worker)', async () => {
    const page = await browser.newPage()
    await page.goto(site)
    const href = await page.getAttribute('link[rel="manifest"]', 'href')
    assert(href, 'sin manifiesto')
    const manifest = await (await fetch(new URL(href!, site + '/'))).json()
    assert(
      manifest.display === 'standalone' && manifest.icons?.some((i: { sizes: string }) => i.sizes === '512x512'),
      'manifiesto incompleto',
    )
    for (const icon of manifest.icons) assert((await fetch(new URL(icon.src, site + '/'))).ok, `falta ${icon.src}`)
    const sw = await page.evaluate(async () => {
      const reg = await Promise.race([
        navigator.serviceWorker.ready,
        new Promise<null>((r) => setTimeout(() => r(null), 15_000)),
      ])
      return Boolean(reg?.active)
    })
    assert(sw, 'el service worker no se activó')
    await page.close()
  })

  await checkCuenta('Ingreso en el sitio y sesión persistente al recargar', async () => {
    const page = await browser.newPage()
    await page.goto(`${site}/ingresar`)
    await page.getByLabel('Correo electrónico').fill(email)
    await page.getByLabel(/^Contraseña/).fill(password)
    await page.getByRole('button', { name: 'Ingresar' }).click()
    await page.getByRole('heading', { name: 'Indicadores' }).waitFor({ timeout: 20_000 })
    await page.reload()
    await page.getByRole('heading', { name: 'Indicadores' }).waitFor({ timeout: 20_000 })
    await page.goto(`${site}/caja`)
    await page.getByRole('heading', { name: 'Caja', exact: true }).waitFor({ timeout: 20_000 })
    await page.close()
  })
} finally {
  await browser.close()
}

if (process.env.RECUPERACION === '1') {
  await checkCuenta('Recuperación de contraseña (correo enviado al administrador)', async () => {
    const { error } = await client().auth.resetPasswordForEmail(email, { redirectTo: `${site}/restablecer` })
    if (error) throw new Error(error.message)
    return 'abra el correo y confirme que el enlace lleva a /restablecer del sitio'
  })
}

console.log(failures === 0 ? '\nProducción verificada.' : `\n${failures} verificación(es) fallaron.`)
process.exit(failures === 0 ? 0 : 1)
