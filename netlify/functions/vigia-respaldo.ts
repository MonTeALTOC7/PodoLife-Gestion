/**
 * Reloj independiente para el vigía de respaldos (Netlify Scheduled Functions, plan gratuito).
 *
 * GitHub Actions no garantiza sus ejecuciones programadas. Cada 3 horas esta función pide a GitHub
 * que ejecute «Vigía de respaldos», que lanza la copia del día si falta y alerta si algo falla.
 *
 * Variable del sitio en Netlify (no va al navegador: solo existe en esta función):
 *   RESPALDO_GITHUB_TOKEN  token «fine-grained» de GitHub limitado a este repositorio con el permiso
 *                          «Actions: Read and write» y nada más.
 * Sin la variable, la función no hace nada y lo deja anotado en su registro.
 */

const REPO = 'MonTeALTOC7/PodoLife-Gestion'
const FLUJO = 'vigia-respaldo.yml'

export default async function vigiaRespaldo(): Promise<Response> {
  const token = process.env.RESPALDO_GITHUB_TOKEN
  if (!token) {
    console.warn('RESPALDO_GITHUB_TOKEN no está configurado: no se avisó al vigía de respaldos.')
    return new Response('sin token', { status: 200 })
  }
  const r = await fetch(`https://api.github.com/repos/${REPO}/actions/workflows/${FLUJO}/dispatches`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
      'User-Agent': 'podolife-vigia-respaldo',
    },
    body: JSON.stringify({ ref: 'main' }),
  })
  if (r.status !== 204) {
    console.error(`GitHub rechazó el aviso al vigía: HTTP ${r.status}`)
    return new Response('error', { status: 502 })
  }
  console.log('Vigía de respaldos solicitado.')
  return new Response('ok', { status: 200 })
}

/** Cada 3 horas, en UTC (Netlify). */
export const config = { schedule: '13 */3 * * *' }
