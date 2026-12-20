// @vitest-environment node
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import sharp from 'sharp'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { LOGO_MAX, prepareLogo } from './prepare-logo.ts'

/** Imagen FICTICIA de prueba (no es el logo oficial): rectángulo apaisado con transparencia. */
async function fictitiousLogo(width: number, height: number) {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}">
    <rect x="0" y="0" width="${width}" height="${height}" fill="none"/>
    <rect x="${width * 0.05}" y="${height * 0.2}" width="${width * 0.9}" height="${height * 0.6}" rx="20" fill="#0E7C86"/>
  </svg>`
  return sharp(Buffer.from(svg)).png().toBuffer()
}

let dir: string
beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), 'podolife-logo-'))
})
afterAll(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('preparación del logo oficial', () => {
  it('convierte a WebP sin recortar ni deformar y conserva la transparencia', async () => {
    const input = join(dir, 'original.png')
    await writeFile(input, await fictitiousLogo(2400, 800))
    const result = await prepareLogo(input, { outDir: join(dir, 'out') })

    const webp = await sharp(await readFile(join(dir, 'out/brand/podolife-logo.webp'))).metadata()
    expect(webp.format).toBe('webp')
    expect(webp.width).toBe(LOGO_MAX)
    expect(webp.height).toBe(400) // misma proporción 3:1
    expect(webp.hasAlpha).toBe(true)

    // Esquina transparente preservada (no se agrega fondo al logo).
    const { data } = await sharp(join(dir, 'out/brand/podolife-logo.webp')).ensureAlpha().raw().toBuffer({
      resolveWithObject: true,
    })
    expect(data[3]).toBe(0)

    expect(result.files.map((f) => [f.path, f.width, f.height])).toEqual([
      ['brand/podolife-logo.webp', 1200, 400],
      ['icons/icon-192.png', 192, 192],
      ['icons/icon-512.png', 512, 512],
      ['icons/icon-maskable-512.png', 512, 512],
    ])
    const origin = JSON.parse(await readFile(join(dir, 'out/brand/origen.json'), 'utf8'))
    expect(origin.source.sha256).toMatch(/^[0-9a-f]{64}$/)
  })

  it('no amplía un original pequeño y coloca el logo completo dentro de la zona segura del icono', async () => {
    const input = join(dir, 'pequeno.png')
    await writeFile(input, await fictitiousLogo(600, 300))
    await prepareLogo(input, { outDir: join(dir, 'out2') })
    const webp = await sharp(join(dir, 'out2/brand/podolife-logo.webp')).metadata()
    expect([webp.width, webp.height]).toEqual([600, 300])

    // En el icono maskable, los bordes (fuera del 80 % central) quedan con el fondo liso.
    const { data, info } = await sharp(join(dir, 'out2/icons/icon-maskable-512.png'))
      .raw()
      .toBuffer({ resolveWithObject: true })
    const px = (x: number, y: number) =>
      Array.from(data.subarray((y * info.width + x) * 4, (y * info.width + x) * 4 + 3))
    expect(px(10, 256)).toEqual([255, 255, 255])
    expect(px(256, 256)).toEqual([14, 124, 134])
  })

  it('rechaza imágenes demasiado pequeñas y colores de fondo inválidos', async () => {
    const tiny = join(dir, 'diminuto.png')
    await writeFile(tiny, await fictitiousLogo(100, 60))
    await expect(prepareLogo(tiny, { outDir: join(dir, 'out3') })).rejects.toThrow(/demasiado pequeña/)
    const ok = join(dir, 'ok.png')
    await writeFile(ok, await fictitiousLogo(600, 300))
    await expect(prepareLogo(ok, { outDir: join(dir, 'out4'), background: 'azul' })).rejects.toThrow(/hexadecimal/)
  })
})
