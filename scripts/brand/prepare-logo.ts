/**
 * Incorporación del logo OFICIAL aportado por el propietario.
 *
 *   node scripts/brand/prepare-logo.ts <original.(png|jpg|webp|svg)> [--salida public] [--fondo #FFFFFF]
 *
 * - Convierte la imagen original a WebP (public/brand/podolife-logo.webp) sin recortar, deformar,
 *   recolorear ni redibujar: solo reduce el tamaño si excede 1200 px y conserva la transparencia.
 *   Si el original es PNG/SVG se codifica sin pérdida.
 * - Genera los iconos PWA (192, 512 y «maskable» 512; el de 192 también sirve como apple-touch) colocando el logo completo,
 *   centrado y proporcional, sobre un fondo liso (blanco por defecto), con el margen de seguridad
 *   que exige cada formato.
 * - Registra en public/brand/origen.json la huella SHA-256 del original y de cada archivo generado
 *   (trazabilidad: permite verificar que provienen del archivo aprobado).
 *
 * No se versiona el archivo original; solo los derivados para la aplicación.
 */
import { createHash } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import sharp from 'sharp'

export const LOGO_MAX = 1200

export interface PreparedFile {
  path: string
  width: number
  height: number
  sha256: string
}

export interface PrepareResult {
  source: { name: string; width: number; height: number; sha256: string }
  files: PreparedFile[]
}

const sha256 = (data: Buffer) => createHash('sha256').update(data).digest('hex')

function parseColor(value: string): { r: number; g: number; b: number; alpha: number } {
  const m = /^#?([0-9a-f]{6})$/i.exec(value.trim())
  if (!m) throw new Error('--fondo debe ser un color hexadecimal, por ejemplo #FFFFFF.')
  const n = Number.parseInt(m[1]!, 16)
  return { r: (n >> 16) & 255, g: (n >> 8) & 255, b: n & 255, alpha: 1 }
}

/** Icono cuadrado: el logo completo, proporcional, dentro de una zona segura sobre fondo liso. */
async function icon(source: Buffer, size: number, safeRatio: number, background: ReturnType<typeof parseColor>) {
  const inner = Math.round(size * safeRatio)
  const logo = await sharp(source, { density: 600 })
    .resize(inner, inner, { fit: 'contain', background: { r: 0, g: 0, b: 0, alpha: 0 }, withoutEnlargement: false })
    .png()
    .toBuffer()
  return sharp({ create: { width: size, height: size, channels: 4, background } })
    .composite([{ input: logo, gravity: 'center' }])
    .png({ compressionLevel: 9 })
    .toBuffer()
}

export async function prepareLogo(
  input: string,
  options: { outDir?: string; background?: string } = {},
): Promise<PrepareResult> {
  const outDir = options.outDir ?? 'public'
  const background = parseColor(options.background ?? '#FFFFFF')
  const original = await readFile(input)
  const meta = await sharp(original, { density: 600 }).metadata()
  if (!meta.width || !meta.height) throw new Error('No se pudo leer la imagen original.')
  if (Math.min(meta.width, meta.height) < 128) {
    throw new Error('La imagen original es demasiado pequeña (mínimo 128 px en su lado menor).')
  }
  const lossless = meta.format === 'png' || meta.format === 'svg'

  const webp = await sharp(original, { density: 600 })
    .resize(LOGO_MAX, LOGO_MAX, { fit: 'inside', withoutEnlargement: true })
    .webp(lossless ? { lossless: true, effort: 6 } : { quality: 92, alphaQuality: 100, effort: 6 })
    .toBuffer()

  const outputs: [string, Buffer][] = [
    ['brand/podolife-logo.webp', webp],
    ['icons/icon-192.png', await icon(original, 192, 0.84, background)],
    ['icons/icon-512.png', await icon(original, 512, 0.84, background)],
    // Íconos «maskable»: el contenido debe caber en el círculo central del 80 %.
    ['icons/icon-maskable-512.png', await icon(original, 512, 0.62, background)],
  ]

  const files: PreparedFile[] = []
  for (const [relative, data] of outputs) {
    const target = join(outDir, relative)
    await mkdir(join(target, '..'), { recursive: true })
    await writeFile(target, data)
    const m = await sharp(data).metadata()
    files.push({ path: relative, width: m.width!, height: m.height!, sha256: sha256(data) })
  }

  const result: PrepareResult = {
    source: { name: basename(input), width: meta.width, height: meta.height, sha256: sha256(original) },
    files,
  }
  await writeFile(join(outDir, 'brand/origen.json'), `${JSON.stringify(result, null, 2)}\n`)
  return result
}

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: { salida: { type: 'string', default: 'public' }, fondo: { type: 'string', default: '#FFFFFF' } },
  })
  const input = positionals[0]
  if (!input) throw new Error('Indique la ruta de la imagen original del logo aportada por el propietario.')
  const result = await prepareLogo(input, { outDir: values.salida, background: values.fondo })
  console.log(`Original: ${result.source.name} (${result.source.width}×${result.source.height})`)
  console.log(`SHA-256 del original: ${result.source.sha256}`)
  for (const f of result.files) console.log(`  ${f.path}  ${f.width}×${f.height}`)
  console.log('\nRevise visualmente los archivos y compile la aplicación (npm run build).')
}

if (import.meta.main) {
  main().catch((error: unknown) => {
    console.error(error instanceof Error ? error.message : error)
    process.exitCode = 1
  })
}
